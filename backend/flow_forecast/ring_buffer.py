"""
High-performance Ring Buffers for Depth Snapshots and Trades.
Thread-safe and optimized for zero allocations during steady-state streaming.
"""

import threading
from typing import List, Optional, Generic, TypeVar

T = TypeVar("T")

class RingBuffer(Generic[T]):
    """Fixed-capacity circular buffer with O(1) append and fast slicing."""
    def __init__(self, capacity: int):
        self.capacity = max(1, capacity)
        self.buffer: List[Optional[T]] = [None] * self.capacity
        self.head = 0
        self.size = 0
        self._lock = threading.RLock()

    def append(self, item: T) -> None:
        with self._lock:
            self.buffer[self.head] = item
            self.head = (self.head + 1) % self.capacity
            if self.size < self.capacity:
                self.size += 1

    def get_latest(self) -> Optional[T]:
        with self._lock:
            if self.size == 0:
                return None
            idx = (self.head - 1) % self.capacity
            return self.buffer[idx]

    def get_previous(self, n_back: int = 1) -> Optional[T]:
        """Returns the item n_back positions before latest (1 = previous item)."""
        with self._lock:
            if n_back >= self.size or n_back < 0:
                return None
            idx = (self.head - 1 - n_back) % self.capacity
            return self.buffer[idx]

    def to_list(self) -> List[T]:
        """Returns ordered list from oldest to newest."""
        with self._lock:
            if self.size == 0:
                return []
            if self.size < self.capacity:
                return [x for x in self.buffer[:self.size] if x is not None]
            # When full, oldest is at head
            return [x for x in (self.buffer[self.head:] + self.buffer[:self.head]) if x is not None]

    def __len__(self) -> int:
        with self._lock:
            return self.size
