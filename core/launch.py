"""Точка входа для сборки (PyInstaller): capri-core.exe = python -m capri_core."""
import multiprocessing
import sys

from capri_core.__main__ import main

if __name__ == "__main__":
    multiprocessing.freeze_support()
    sys.exit(main())
