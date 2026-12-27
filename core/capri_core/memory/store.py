"""Память Капри (ТЗ 3.6): SQLite в %APPDATA%/Capri/memory.db. Всё локально.
  facts   — что она знает: о носителе (user), свои мнения (opinion), события (event), что смотрела и писала (did);
  log     — сырые реплики разговора: ждут «сна», во сне сжимаются в факты и запись дневника;
  journal — её собственные дела, пока носителя нет («пока тебя не было, я…»);
  diary   — дневник: одна запись за «сон»;
  kv      — счётчики отношений: с какого дня знакомы, сколько говорили.
Поиск — по словам (FTS5) с грубым отсечением окончаний и по смыслу (локальные эмбеддинги, memory/vectors.py) + свежесть и важность.
Носитель видит всё в настройках (файл-зеркало memory_view.json) и может удалить запись или всё сразу."""
from __future__ import annotations

import json
import re
import sqlite3
import threading
import time
from pathlib import Path

from ..config import DATA
from .vectors import Embedder

import numpy as np

STOP = set("и в во на не что как это этот эта эти ты я мне меня мой моя мои твой у с со по а но же бы то за к ко от для про или ну да нет ещё еще уже так вот там тут "
           "он она они оно его её ее их мы вы нам вас был была было были быть есть когда если чтобы тоже очень просто надо можно капри носитель".split())
KINDS = ("user", "opinion", "event", "did")


def words(text: str) -> list[str]:
    return [w for w in re.findall(r"[a-zа-я0-9]+", text.lower().replace("ё", "е")) if len(w) >= 3 and w not in STOP]


def stem(w: str) -> str:
    """грубо: длинным словам отрезаем окончание («спутники», «спутником» → «спутн»)"""
    return w if len(w) <= 4 else w[: max(4, len(w) - 2)] if len(w) <= 7 else w[: len(w) - 3]


class Memory:
    def __init__(self, path: Path | None = None) -> None:
        self.path = path or (DATA / "memory.db")
        self.view = self.path.with_name("memory_view.json")
        self.db = sqlite3.connect(str(self.path), check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(
            """
            create table if not exists facts(id integer primary key, kind text, text text, created real, used real, weight real default 1, source text);
            create virtual table if not exists facts_fts using fts5(stems, tokenize='unicode61');
            create table if not exists log(id integer primary key, ts real, role text, text text, done integer default 0);
            create table if not exists journal(id integer primary key, ts real, kind text, text text, told integer default 0);
            create table if not exists diary(id integer primary key, day text, ts real, text text);
            create table if not exists kv(k text primary key, v text);
            create table if not exists vec(id integer primary key, v blob);
            """
        )
        self.db.commit()
        self.lock = threading.RLock()
        # поиск по смыслу: модель грузится в фоне, когда в памяти есть что искать
        self.emb: Embedder | None = None
        if not self.get("first_day"):
            self.set("first_day", time.strftime("%Y-%m-%d"))
        self.write_view()

    # ---------------------------------------------------------------- мелочи
    def get(self, k: str, default: str = "") -> str:
        r = self.db.execute("select v from kv where k=?", (k,)).fetchone()
        return r["v"] if r else default

    def set(self, k: str, v: object) -> None:
        self.db.execute("insert into kv(k,v) values(?,?) on conflict(k) do update set v=excluded.v", (k, str(v)))
        self.db.commit()

    def bump(self, k: str, by: int = 1) -> int:
        n = int(self.get(k, "0") or 0) + by
        self.set(k, n)
        return n

    # ---------------------------------------------------------------- поиск по смыслу
    def use_embedder(self, emb: Embedder) -> None:
        """подключить эмбеддинги; модель грузится, только если уже есть что вспоминать"""
        self.emb = emb
        emb.on_ready = lambda: threading.Thread(target=self.backfill, daemon=True).start()
        if self.db.execute("select count(*) from facts").fetchone()[0]:
            emb.start()

    def backfill(self) -> int:
        """векторы для воспоминаний, у которых их ещё нет (после загрузки модели)"""
        if not self.emb or not self.emb.ready:
            return 0
        with self.lock:
            rows = self.db.execute("select id, text from facts where id not in (select id from vec)").fetchall()
        n = 0
        for i in range(0, len(rows), 32):
            part = rows[i:i + 32]
            v = self.emb.embed([r["text"] for r in part])
            if v is None:
                break
            with self.lock:
                self.db.executemany("insert or replace into vec(id, v) values(?,?)", [(r["id"], v[j].tobytes()) for j, r in enumerate(part)])
                self.db.commit()
            n += len(part)
        return n

    def _vec_add(self, fid: int, text: str) -> None:
        if self.emb is None:
            return
        if not self.emb.ready:
            self.emb.start()      # первое воспоминание — пора грузить модель; вектор доделает backfill
            return
        v = self.emb.embed([text])
        if v is not None:
            with self.lock:
                self.db.execute("insert or replace into vec(id, v) values(?,?)", (fid, v[0].tobytes()))
                self.db.commit()

    def _similar(self, query: str, kind: str | None = None) -> dict[int, float]:
        """id → близость по смыслу (косинус 0..1) для всех воспоминаний; модели нет — пусто"""
        if not self.emb or not self.emb.ready or not query.strip():
            return {}
        q = self.emb.embed([query])
        if q is None:
            return {}
        with self.lock:
            sql = "select vec.id, vec.v from vec join facts f on f.id = vec.id" + (" where f.kind=?" if kind else "")
            rows = self.db.execute(sql, (kind,) if kind else ()).fetchall()
        if not rows:
            return {}
        m = np.frombuffer(b"".join(r["v"] for r in rows), dtype=np.float32).reshape(len(rows), -1)
        sims = m @ q[0]
        return {int(r["id"]): float(sims[i]) for i, r in enumerate(rows)}

    # ---------------------------------------------------------------- факты
    def remember(self, text: str, kind: str = "user", source: str = "chat", weight: float = 1.0) -> int:
        """запомнить; очень похожее уже есть — освежить его, а не плодить двойников"""
        text = re.sub(r"\s+", " ", str(text)).strip()[:300]
        if len(text) < 3:
            return 0
        kind = kind if kind in KINDS else "user"
        mine = {stem(w) for w in words(text)}
        now = time.time()
        for r in self.db.execute("select id, text, weight from facts where kind=?", (kind,)):
            other = {stem(w) for w in words(r["text"])}
            if mine and other and len(mine & other) / len(mine | other) >= 0.7:
                keep = text if len(text) >= len(r["text"]) else r["text"]
                self.db.execute("update facts set text=?, used=?, weight=? where id=?", (keep, now, min(5.0, r["weight"] + 0.5), r["id"]))
                self._index(r["id"], keep)
                self.db.commit()
                self._vec_add(int(r["id"]), keep)
                self.write_view()
                return int(r["id"])
        cur = self.db.execute("insert into facts(kind,text,created,used,weight,source) values(?,?,?,?,?,?)", (kind, text, now, now, weight, source))
        self._index(cur.lastrowid, text)
        self.db.commit()
        self._vec_add(int(cur.lastrowid), text)
        self.write_view()
        return int(cur.lastrowid)

    def _index(self, fid: int, text: str) -> None:
        self.db.execute("delete from facts_fts where rowid=?", (fid,))
        self.db.execute("insert into facts_fts(rowid, stems) values(?,?)", (fid, " ".join(stem(w) for w in words(text))))

    def _match(self, query: str) -> list[tuple[int, sqlite3.Row]]:
        """кандидаты по словам запроса: (сколько слов совпало, запись). Считаем сами: на маленькой базе bm25 ничего не значит."""
        st = list(dict.fromkeys(stem(w) for w in words(query)))[:14]
        if not st:
            return []
        q = " OR ".join(f'"{x}"*' for x in st)
        try:
            rows = self.db.execute(
                "select f.*, facts_fts.stems as stems from facts_fts join facts f on f.id = facts_fts.rowid where facts_fts match ? limit 60", (q,)
            ).fetchall()
        except sqlite3.OperationalError:
            return []
        out = []
        for r in rows:
            have = r["stems"].split()
            hits = sum(1 for x in st if any(h.startswith(x) or x.startswith(h) for h in have))
            if hits:
                out.append((hits, r))
        return out

    SIM_MIN = 0.33   # ниже — «не про то»: на русских фразах верные совпадения 0.37–0.72, посторонние ≤ 0.26

    def recall(self, query: str, n: int = 5) -> list[sqlite3.Row]:
        """что вспоминается: совпавшие слова и близость по смыслу; при равенстве — важность и свежесть"""
        now = time.time()
        hits = {int(r["id"]): (h, r) for h, r in self._match(query)}
        sims = self._similar(query)
        ids = set(hits) | {i for i, v in sims.items() if v >= self.SIM_MIN}
        if not ids:
            return []
        rows_by_id = {i: hr[1] for i, hr in hits.items()}
        missing = [i for i in ids if i not in rows_by_id]
        if missing:
            for r in self.db.execute(f"select * from facts where id in ({','.join('?' * len(missing))})", missing):
                rows_by_id[int(r["id"])] = r

        def score(i: int) -> float:
            r = rows_by_id[i]
            sim = sims.get(i, 0.0)
            return (hits[i][0] if i in hits else 0) + 2.5 * max(0.0, sim - 0.3) + 0.05 * r["weight"] + 0.1 / (1 + (now - r["used"]) / 86400 / 14)

        order = sorted((i for i in ids if i in rows_by_id), key=score, reverse=True)
        rows = [rows_by_id[i] for i in order[:n]]
        if rows:
            self.db.executemany("update facts set used=? where id=?", [(now, r["id"]) for r in rows])
            self.db.commit()
        return rows

    def core(self, n: int = 5) -> list[sqlite3.Row]:
        """главное о носителе — помнит всегда (имя, вкусы): самое важное и часто нужное"""
        return self.db.execute("select * from facts where kind='user' order by weight desc, used desc limit ?", (n,)).fetchall()

    def context(self, text: str, limit: int = 420) -> str:
        """строка для подсказки модели: что она помнит (всегда) и что всплыло по теме"""
        seen: set[int] = set()
        parts: list[str] = []
        for r in self.core(4):
            seen.add(r["id"])
            parts.append(r["text"])
        for r in self.recall(text, 4):
            if r["id"] not in seen:
                seen.add(r["id"])
                parts.append(r["text"])
        out = "; ".join(parts)
        return out[:limit]

    def forget(self, fid: int) -> bool:
        cur = self.db.execute("delete from facts where id=?", (fid,))
        self.db.execute("delete from facts_fts where rowid=?", (fid,))
        self.db.execute("delete from vec where id=?", (fid,))
        self.db.commit()
        self.write_view()
        return cur.rowcount > 0

    def forget_like(self, text: str) -> str:
        """«забудь, что…» — убрать воспоминание, которое действительно про это (совпала хотя бы половина слов); возвращает, что забыла"""
        need = max(1, (len(set(stem(w) for w in words(text))) + 1) // 2)
        cand = [(h, r) for h, r in self._match(text) if h >= need]
        if not cand:
            # по словам не нашлось — может, сказано иначе («забудь про моего кота» ↔ «у него есть кошка»)
            sims = self._similar(text)
            best_id = max(sims, key=sims.get) if sims else None
            if best_id is None or sims[best_id] < 0.5:   # стираем только при уверенном совпадении
                return ""
            r = self.db.execute("select * from facts where id=?", (best_id,)).fetchone()
            if not r:
                return ""
            self.forget(best_id)
            return r["text"]
        cand.sort(key=lambda hr: (hr[0], -len(hr[1]["text"])), reverse=True)
        best = cand[0][1]
        self.forget(best["id"])
        return best["text"]

    def forget_all(self) -> None:
        for t in ("facts", "facts_fts", "vec", "log", "journal", "diary"):
            self.db.execute(f"delete from {t}")
        self.db.commit()
        self.write_view()

    # ---------------------------------------------------------------- лог разговора (ждёт «сна»)
    def log(self, role: str, text: str) -> None:
        text = re.sub(r"<[^>]{1,40}>", " ", text)          # без служебных тегов
        text = re.sub(r"\[[^\]]{0,400}\]", " ", text)      # и без служебных пометок в скобках
        text = re.sub(r"\s+", " ", text).strip()[:600]
        if text:
            self.db.execute("insert into log(ts,role,text) values(?,?,?)", (time.time(), role, text))
            self.db.commit()

    def pending(self, limit: int = 80) -> list[sqlite3.Row]:
        return self.db.execute("select * from log where done=0 order by id limit ?", (limit,)).fetchall()

    def mark_done(self, upto_id: int) -> None:
        self.db.execute("update log set done=1 where id<=?", (upto_id,))
        self.db.execute("delete from log where done=1 and ts<?", (time.time() - 14 * 86400,))   # сырой лог дольше двух недель не храним
        self.db.commit()

    # ---------------------------------------------------------------- её журнал и дневник
    def journal_add(self, text: str, kind: str = "did") -> int:
        text = re.sub(r"\s+", " ", str(text)).strip()[:400]
        if not text:
            return 0
        cur = self.db.execute("insert into journal(ts,kind,text) values(?,?,?)", (time.time(), kind, text))
        self.db.commit()
        return int(cur.lastrowid)

    def journal_untold(self) -> list[sqlite3.Row]:
        return self.db.execute("select * from journal where told=0 order by id").fetchall()

    def journal_recent(self, n: int = 5) -> list[sqlite3.Row]:
        return self.db.execute("select * from journal order by id desc limit ?", (n,)).fetchall()[::-1]

    def journal_told(self) -> None:
        self.db.execute("update journal set told=1 where told=0")
        self.db.commit()

    def diary_add(self, text: str) -> None:
        text = str(text).strip()[:1500]
        if text:
            self.db.execute("insert into diary(day,ts,text) values(?,?,?)", (time.strftime("%Y-%m-%d"), time.time(), text))
            self.db.commit()
            self.write_view()

    def diary_last(self, n: int = 3) -> list[sqlite3.Row]:
        return self.db.execute("select * from diary order by id desc limit ?", (n,)).fetchall()[::-1]

    # ---------------------------------------------------------------- отношения
    def relation(self) -> str:
        """коротко для подсказки: давно ли знакомы и насколько близки (растёт от общения; только тон, без ограничений)"""
        first = self.get("first_day") or time.strftime("%Y-%m-%d")
        try:
            days = max(0, int((time.time() - time.mktime(time.strptime(first, "%Y-%m-%d"))) // 86400))
        except ValueError:
            days = 0
        turns = int(self.get("turns", "0") or 0)
        level = "только познакомились" if turns < 15 else "уже привыкаете друг к другу" if turns < 80 else "давно вместе, он тебе свой" if turns < 400 else "не разлей вода"
        return f"вы знакомы {days} дн., {level}"

    # ---------------------------------------------------------------- зеркало для окна настроек
    def write_view(self) -> None:
        try:
            facts = [dict(id=r["id"], kind=r["kind"], text=r["text"], day=time.strftime("%d.%m.%Y", time.localtime(r["created"])))
                     for r in self.db.execute("select * from facts order by kind, weight desc, id desc limit 300")]
            diary = [dict(day=r["day"], text=r["text"]) for r in self.db.execute("select * from diary order by id desc limit 30")]
            self.view.write_text(json.dumps({"facts": facts, "diary": diary, "relation": self.relation()}, ensure_ascii=False), encoding="utf-8")
        except (OSError, sqlite3.Error):
            pass
