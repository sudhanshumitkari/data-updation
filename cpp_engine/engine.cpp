#include "engine.h"
#include <unordered_map>
#include <vector>
#include <string>
#include <cstring>
#include <mutex>
#include <cmath>
#include <chrono>

struct InstrumentState {
    std::string instrument_key;
    std::string symbol;
    double ltp = 0.0;
    double prev_close = 0.0;
    double open = 0.0;
    double high = 0.0;
    double low = 0.0;
    double close = 0.0;
    double change = 0.0;
    double change_pct = 0.0;
    uint64_t volume = 0;
    double bid_price = 0.0;
    double ask_price = 0.0;
    uint32_t bid_qty = 0;
    uint32_t ask_qty = 0;
    uint64_t last_trade_time = 0;
    uint64_t update_count = 0;
    int32_t price_direction = 0;
};

static std::unordered_map<std::string, InstrumentState> g_instruments;
static std::vector<std::string> g_key_order;
static std::mutex g_mutex;

static uint64_t current_time_ms() {
    return std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::system_clock::now().time_since_epoch()
    ).count();
}

extern "C" {

ENGINE_API void engine_init() {
    std::lock_guard<std::mutex> lock(g_mutex);
    g_instruments.clear();
    g_key_order.clear();
}

ENGINE_API void engine_register_instrument(const char* instrument_key, const char* symbol, double prev_close) {
    if (!instrument_key || !symbol) return;
    std::lock_guard<std::mutex> lock(g_mutex);
    std::string key(instrument_key);
    
    if (g_instruments.find(key) == g_instruments.end()) {
        g_key_order.push_back(key);
    }
    
    InstrumentState state;
    state.instrument_key = key;
    state.symbol = symbol;
    state.prev_close = prev_close;
    state.close = prev_close;
    state.open = prev_close;
    state.high = prev_close;
    state.low = prev_close;
    state.ltp = prev_close;
    state.change = 0.0;
    state.change_pct = 0.0;
    state.volume = 0;
    state.update_count = 0;
    state.last_trade_time = current_time_ms();
    
    g_instruments[key] = state;
}

ENGINE_API void engine_process_tick(const RawTick* tick) {
    if (!tick || !tick->instrument_key) return;
    
    std::lock_guard<std::mutex> lock(g_mutex);
    std::string key(tick->instrument_key);
    auto it = g_instruments.find(key);
    
    if (it == g_instruments.end()) {
        InstrumentState state;
        state.instrument_key = key;
        state.symbol = tick->symbol ? tick->symbol : key;
        g_key_order.push_back(key);
        it = g_instruments.emplace(key, state).first;
    }
    
    InstrumentState& state = it->second;
    
    if (tick->symbol && tick->symbol[0] != '\0') {
        state.symbol = tick->symbol;
    }
    
    double old_ltp = state.ltp;
    if (tick->ltp > 0.0) {
        if (old_ltp > 0.0) {
            if (tick->ltp > old_ltp) state.price_direction = 1;
            else if (tick->ltp < old_ltp) state.price_direction = -1;
            else state.price_direction = 0;
        }
        state.ltp = tick->ltp;
    }
    
    if (tick->prev_close > 0.0) {
        state.prev_close = tick->prev_close;
    }
    if (tick->open > 0.0) {
        state.open = tick->open;
    }
    if (tick->high > 0.0) {
        state.high = tick->high;
    } else if (state.ltp > state.high && state.ltp > 0.0) {
        state.high = state.ltp;
    }
    if (tick->low > 0.0) {
        state.low = tick->low;
    } else if ((state.low <= 0.0 || state.ltp < state.low) && state.ltp > 0.0) {
        state.low = state.ltp;
    }
    if (tick->close > 0.0) {
        state.close = tick->close;
    }
    
    // Calculate metrics
    if (state.prev_close > 0.0 && state.ltp > 0.0) {
        state.change = state.ltp - state.prev_close;
        state.change_pct = (state.change / state.prev_close) * 100.0;
    } else if (state.open > 0.0 && state.ltp > 0.0) {
        state.change = state.ltp - state.open;
        state.change_pct = (state.change / state.open) * 100.0;
    }
    
    if (tick->volume > 0) {
        state.volume = tick->volume;
    }
    if (tick->bid_price > 0.0) state.bid_price = tick->bid_price;
    if (tick->ask_price > 0.0) state.ask_price = tick->ask_price;
    if (tick->bid_qty > 0) state.bid_qty = tick->bid_qty;
    if (tick->ask_qty > 0) state.ask_qty = tick->ask_qty;
    
    state.last_trade_time = tick->timestamp_ms > 0 ? tick->timestamp_ms : current_time_ms();
    state.update_count++;
}

static void copy_to_snapshot(const InstrumentState& src, MarketSnapshot& dst) {
    std::memset(&dst, 0, sizeof(MarketSnapshot));
    std::strncpy(dst.instrument_key, src.instrument_key.c_str(), sizeof(dst.instrument_key) - 1);
    std::strncpy(dst.symbol, src.symbol.c_str(), sizeof(dst.symbol) - 1);
    dst.ltp = src.ltp;
    dst.prev_close = src.prev_close;
    dst.open = src.open;
    dst.high = src.high;
    dst.low = src.low;
    dst.close = src.close;
    dst.change = src.change;
    dst.change_pct = src.change_pct;
    dst.volume = src.volume;
    dst.bid_price = src.bid_price;
    dst.ask_price = src.ask_price;
    dst.bid_qty = src.bid_qty;
    dst.ask_qty = src.ask_qty;
    dst.last_trade_time = src.last_trade_time;
    dst.update_count = src.update_count;
    dst.price_direction = src.price_direction;
}

ENGINE_API int32_t engine_get_snapshot_count() {
    std::lock_guard<std::mutex> lock(g_mutex);
    return static_cast<int32_t>(g_instruments.size());
}

ENGINE_API int32_t engine_get_all_snapshots(MarketSnapshot* out_buffer, int32_t max_count) {
    if (!out_buffer || max_count <= 0) return 0;
    
    std::lock_guard<std::mutex> lock(g_mutex);
    int32_t count = 0;
    
    for (const auto& key : g_key_order) {
        if (count >= max_count) break;
        auto it = g_instruments.find(key);
        if (it != g_instruments.end()) {
            copy_to_snapshot(it->second, out_buffer[count]);
            count++;
        }
    }
    return count;
}

ENGINE_API int32_t engine_get_snapshot(const char* instrument_key, MarketSnapshot* out_snapshot) {
    if (!instrument_key || !out_snapshot) return 0;
    
    std::lock_guard<std::mutex> lock(g_mutex);
    auto it = g_instruments.find(instrument_key);
    if (it != g_instruments.end()) {
        copy_to_snapshot(it->second, *out_snapshot);
        return 1;
    }
    return 0;
}

ENGINE_API void engine_reset() {
    std::lock_guard<std::mutex> lock(g_mutex);
    for (auto& pair : g_instruments) {
        pair.second.update_count = 0;
        pair.second.volume = 0;
        pair.second.price_direction = 0;
    }
}

} // extern "C"

