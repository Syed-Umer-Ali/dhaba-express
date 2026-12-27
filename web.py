"""Start the Dhaba Express web UI:  uv run web.py"""
import threading
import webbrowser

import uvicorn

URL = "http://127.0.0.1:8000"

if __name__ == "__main__":
    print(f"Dhaba Express web UI: {URL}  (Ctrl+C to stop)")
    threading.Timer(1.2, lambda: webbrowser.open(URL)).start()
    uvicorn.run("dhaba.web:app", host="127.0.0.1", port=8000, log_level="warning")
