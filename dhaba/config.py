"""All settings in one place. Values come from .env."""
import os
import tempfile

from dotenv import load_dotenv

load_dotenv()


def _writable_path(path: str, filename: str) -> str:
    """Return an absolute path that can actually be written to.

    Normally the path from the env var (or the project folder) is used. On a
    read-only host (like Vercel's serverless functions, where only /tmp can be
    written) fall back to the temp folder instead of crashing on the first
    write. Absolute paths are used so a later change of working directory
    cannot break them.
    """
    target = os.path.abspath(path or filename)
    folder = os.path.dirname(target)
    try:
        fd, probe = tempfile.mkstemp(prefix=".dhaba-write-test-", dir=folder)
        os.close(fd)
        os.remove(probe)
        return target
    except OSError:
        return os.path.join(tempfile.gettempdir(), os.path.basename(target) or filename)


DB_PATH: str = _writable_path(os.getenv("DB_PATH", ""), "dhaba.db")
LOG_FILE: str = _writable_path(os.getenv("LOG_FILE", ""), "dhaba.log")
REPORT_FILE: str = _writable_path(os.getenv("REPORT_FILE", ""), "report.json")
WEATHER_URL: str = os.getenv(
    "WEATHER_URL", "https://api.open-meteo.com/v1/forecast"
)
STOVES: int = int(os.getenv("STOVES", "2"))
PAYMENT_TIMEOUT: float = float(os.getenv("PAYMENT_TIMEOUT", "2"))
