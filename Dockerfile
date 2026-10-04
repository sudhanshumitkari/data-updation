FROM python:3.11-slim

WORKDIR /app

# Install build tools for optional C++ engine compilation
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc \
    g++ \
    curl \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# Compile native Linux engine if source exists
RUN if [ -f "cpp_engine/engine.cpp" ]; then \
    g++ -O3 -shared -fPIC cpp_engine/engine.cpp -o cpp_engine/market_engine.so || true; \
    fi

ENV PORT=8000
EXPOSE 8000

CMD ["sh", "-c", "uvicorn backend.server:app --host 0.0.0.0 --port ${PORT:-8000}"]
