"""All settings in one place. Values come from .env."""
import os

from dotenv import load_dotenv

load_dotenv()

# On Vercel the project folder is read-only; only /tmp can be written to.
# So on Vercel the database, log file and report live there instead.
_ON_VERCEL = bool(os.getenv("VERCEL"))


def _default_path(filename: str) -> str:
    return f"/tmp/{filename}" if _ON_VERCEL else filename


DB_PATH: str = os.getenv("DB_PATH", _default_path("dhaba.db"))
LOG_FILE: str = os.getenv("LOG_FILE", _default_path("dhaba.log"))
REPORT_FILE: str = os.getenv("REPORT_FILE", _default_path("report.json"))
WEATHER_URL: str = os.getenv(
    "WEATHER_URL", "https://api.open-meteo.com/v1/forecast"
)
STOVES: int = int(os.getenv("STOVES", "2"))
PAYMENT_TIMEOUT: float = float(os.getenv("PAYMENT_TIMEOUT", "2"))
