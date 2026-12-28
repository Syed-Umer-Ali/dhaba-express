"""All settings in one place. Values come from .env."""
import os
import tempfile

from dotenv import load_dotenv

load_dotenv()


def _default_data_dir() -> str:
    """Where the database, log and report go when no env var says otherwise.

    Normally the project folder. On a read-only host (like Vercel's serverless
    functions, where only /tmp can be written) fall back to the system temp
    folder instead of crashing on the first write.
    """
    try:
        fd, probe = tempfile.mkstemp(prefix=".dhaba-write-test-", dir=".")
        os.close(fd)
        os.remove(probe)
    except OSError:
        return tempfile.gettempdir()
    return "."


_DATA_DIR = _default_data_dir()


def _default_path(filename: str) -> str:
    return filename if _DATA_DIR == "." else os.path.join(_DATA_DIR, filename)


DB_PATH: str = os.getenv("DB_PATH", _default_path("dhaba.db"))
LOG_FILE: str = os.getenv("LOG_FILE", _default_path("dhaba.log"))
REPORT_FILE: str = os.getenv("REPORT_FILE", _default_path("report.json"))
WEATHER_URL: str = os.getenv(
    "WEATHER_URL", "https://api.open-meteo.com/v1/forecast"
)
STOVES: int = int(os.getenv("STOVES", "2"))
PAYMENT_TIMEOUT: float = float(os.getenv("PAYMENT_TIMEOUT", "2"))
