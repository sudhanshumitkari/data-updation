import os
import re
from typing import List, Dict

INSTRUMENTS_FILE = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "INSTRUMENTS.csv")
)

def parse_instruments(file_path: str = INSTRUMENTS_FILE) -> List[Dict[str, str]]:
    """
    Parses INSTRUMENTS.csv which has lines in format:
    NSE_EQ|INE785M01021: PCJEWELLER (NSE)
    Returns list of dicts:
    [
      {
        "instrument_key": "NSE_EQ|INE785M01021",
        "symbol": "PCJEWELLER",
        "name": "PCJEWELLER (NSE)",
        "exchange": "NSE"
      }, ...
    ]
    """
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"Instruments file not found at: {file_path}")

    instruments = []
    seen_keys = set()

    with open(file_path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue

            # Check if line contains a colon
            if ":" in line:
                parts = line.split(":", 1)
                inst_key = parts[0].strip()
                full_name = parts[1].strip()
            else:
                inst_key = line
                full_name = line

            if not inst_key or inst_key in seen_keys:
                continue

            seen_keys.add(inst_key)

            # Extract clean symbol and exchange
            # e.g., 'PCJEWELLER (NSE)' -> symbol: 'PCJEWELLER', exchange: 'NSE'
            match = re.match(r"^(.*?)(?:\s*\((.*?)\))?$", full_name)
            if match:
                symbol = match.group(1).strip()
                exchange = match.group(2).strip() if match.group(2) else "NSE"
            else:
                symbol = full_name
                exchange = "NSE"

            instruments.append({
                "instrument_key": inst_key,
                "symbol": symbol,
                "name": full_name,
                "exchange": exchange,
            })

    return instruments

if __name__ == "__main__":
    items = parse_instruments()
    print(f"Total parsed instruments: {len(items)}")
    for item in items[:5]:
        print(item)

