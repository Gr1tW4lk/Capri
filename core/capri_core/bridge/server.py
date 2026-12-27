"""Связь с лицом (Electron): WebSocket на 127.0.0.1 с секретным токеном. Одно лицо — одно подключение."""
from __future__ import annotations

import asyncio
import hmac
import json
from typing import Awaitable, Callable
from urllib.parse import parse_qs, urlparse

import websockets
from websockets.asyncio.server import ServerConnection, serve

Handler = Callable[[dict], Awaitable[None]]


class Bridge:
    def __init__(self, port: int, token: str) -> None:
        self.port = port
        self.token = token
        self.conn: ServerConnection | None = None
        self.on_message: Handler | None = None
        self.on_connect: Callable[[], Awaitable[None]] | None = None
        self._lock = asyncio.Lock()
        self._tasks: set[asyncio.Task] = set()

    async def send(self, msg: dict) -> None:
        c = self.conn
        if not c:
            return
        try:
            async with self._lock:
                await c.send(json.dumps(msg, ensure_ascii=False))
        except websockets.ConnectionClosed:
            pass

    async def _serve(self, ws: ServerConnection) -> None:
        q = parse_qs(urlparse(ws.request.path).query)
        if not hmac.compare_digest(q.get("token", [""])[0].encode(), self.token.encode()):
            await ws.close(4001, "bad token")
            return
        self.conn = ws
        if self.on_connect:
            await self.on_connect()
        try:
            async for raw in ws:
                try:
                    msg = json.loads(raw)
                except json.JSONDecodeError:
                    continue
                if self.on_message and isinstance(msg, dict):
                    t = asyncio.create_task(self.on_message(msg))
                    self._tasks.add(t)  # держим ссылку, иначе задачу может убрать сборщик мусора
                    t.add_done_callback(self._tasks.discard)
        except websockets.ConnectionClosed:
            pass
        finally:
            if self.conn is ws:
                self.conn = None

    async def run(self) -> None:
        async with serve(self._serve, "127.0.0.1", self.port, max_size=8 * 1024 * 1024):
            await asyncio.Future()
