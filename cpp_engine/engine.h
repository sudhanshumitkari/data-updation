#ifndef MARKET_ENGINE_H
#define MARKET_ENGINE_H

#ifdef _WIN32
  #define ENGINE_API __declspec(dllexport)
#else
  #define ENGINE_API
#endif

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#pragma pack(push, 1)
typedef struct {
    char instrument_key[64];
    char symbol[32];
    double ltp;
    double prev_close;
    double open;
    double high;
    double low;
    double close;
    double change;
    double change_pct;
    uint64_t volume;
    double bid_price;
    double ask_price;
    uint32_t bid_qty;
    uint32_t ask_qty;
    uint64_t last_trade_time; // epoch ms
    uint64_t update_count;
    int32_t price_direction;  // 1 = up, -1 = down, 0 = unchanged
} MarketSnapshot;

typedef struct {
    const char* instrument_key;
    const char* symbol;
    double ltp;
    double prev_close;
    double open;
    double high;
    double low;
    double close;
    uint64_t volume;
    double bid_price;
    double ask_price;
    uint32_t bid_qty;
    uint32_t ask_qty;
    uint64_t timestamp_ms;
} RawTick;
#pragma pack(pop)

ENGINE_API void engine_init();
ENGINE_API void engine_register_instrument(const char* instrument_key, const char* symbol, double prev_close);
ENGINE_API void engine_process_tick(const RawTick* tick);
ENGINE_API int32_t engine_get_snapshot_count();
ENGINE_API int32_t engine_get_all_snapshots(MarketSnapshot* out_buffer, int32_t max_count);
ENGINE_API int32_t engine_get_snapshot(const char* instrument_key, MarketSnapshot* out_snapshot);
ENGINE_API void engine_reset();

#ifdef __cplusplus
}
#endif

#endif // MARKET_ENGINE_H

