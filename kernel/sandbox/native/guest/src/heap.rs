//! One heap for Rust and QuickJS. `renew` starts a fresh one in new pages, so that a script loaded
//! afterwards shares as few pages as possible with the runtime below it.

use std::alloc::{GlobalAlloc, Layout};
use std::cell::UnsafeCell;
use std::ptr::null_mut;

use dlmalloc::Dlmalloc;

const PAGE: usize = 64 * 1024;
const GROWTH: usize = 512 * 1024;
const HEADER: usize = 8;

struct Pages;

// SAFETY: every region comes from growing linear memory, which is zeroed and never shrinks.
unsafe impl dlmalloc::Allocator for Pages {
    fn alloc(&self, size: usize) -> (*mut u8, usize, u32) {
        let size = size.next_multiple_of(GROWTH);
        let start = core::arch::wasm32::memory_grow(0, size / PAGE);
        if start == usize::MAX {
            return (null_mut(), 0, 0);
        }
        ((start * PAGE) as *mut u8, size, 0)
    }

    fn remap(&self, _: *mut u8, _: usize, _: usize, _: bool) -> *mut u8 {
        null_mut()
    }

    fn free_part(&self, _: *mut u8, _: usize, _: usize) -> bool {
        false
    }

    fn free(&self, _: *mut u8, _: usize) -> bool {
        false
    }

    fn can_release_part(&self, _: u32) -> bool {
        false
    }

    fn allocates_zeros(&self) -> bool {
        true
    }

    fn page_size(&self) -> usize {
        PAGE
    }
}

struct State {
    heap: Dlmalloc<Pages>,
    /// Blocks below this address belong to an earlier heap and are never reused.
    floor: usize,
    closed: bool,
}

pub struct Heap(UnsafeCell<State>);

// SAFETY: the guest has one thread.
unsafe impl Sync for Heap {}

#[global_allocator]
static HEAP: Heap = Heap(UnsafeCell::new(State {
    heap: Dlmalloc::new_with_allocator(Pages),
    floor: 0,
    closed: false,
}));

#[allow(clippy::mut_from_ref)]
fn state() -> &'static mut State {
    // SAFETY: the guest has one thread and no allocator call re-enters another.
    unsafe { &mut *HEAP.0.get() }
}

/// While closed, QuickJS gets no new blocks and has to use up the ones it already holds.
pub fn close() {
    state().closed = true;
}

pub fn renew() {
    let state = state();
    state.heap = Dlmalloc::new_with_allocator(Pages);
    state.floor = core::arch::wasm32::memory_size(0) * PAGE;
    state.closed = false;
}

// SAFETY: dlmalloc upholds the contract, and blocks of an earlier heap are only read.
unsafe impl GlobalAlloc for Heap {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        unsafe { state().heap.malloc(layout.size(), layout.align()) }
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        unsafe { state().heap.calloc(layout.size(), layout.align()) }
    }

    unsafe fn dealloc(&self, block: *mut u8, layout: Layout) {
        let state = state();
        if block as usize >= state.floor {
            unsafe { state.heap.free(block, layout.size(), layout.align()) }
        }
    }

    unsafe fn realloc(&self, block: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        let state = state();
        if block as usize >= state.floor {
            return unsafe {
                state
                    .heap
                    .realloc(block, layout.size(), layout.align(), size)
            };
        }
        unsafe {
            let moved = state.heap.malloc(size, layout.align());
            if !moved.is_null() {
                moved.copy_from_nonoverlapping(block, layout.size().min(size));
            }
            moved
        }
    }
}

/// QuickJS frees without a size, so each of its blocks starts with one.
pub struct ScriptHeap;

/// Rounds a request up to whole words, or refuses one that cannot fit the address space.
fn rounded(size: usize) -> Option<usize> {
    (size <= isize::MAX as usize - 2 * HEADER).then(|| size.next_multiple_of(HEADER))
}

fn layout(rounded: usize) -> Layout {
    // SAFETY: the size is a multiple of the alignment and below `isize::MAX`.
    unsafe { Layout::from_size_align_unchecked(rounded + HEADER, HEADER) }
}

unsafe fn size_of_block(block: *mut u8) -> usize {
    unsafe { block.sub(HEADER).cast::<usize>().read() }
}

unsafe fn finish(raw: *mut u8, size: usize) -> *mut u8 {
    if raw.is_null() {
        return raw;
    }
    unsafe {
        raw.cast::<usize>().write(size);
        raw.add(HEADER)
    }
}

// SAFETY: blocks come from the global heap with their size recorded in front.
unsafe impl rquickjs::allocator::Allocator for ScriptHeap {
    fn alloc(&mut self, size: usize) -> *mut u8 {
        match rounded(size) {
            Some(size) if !state().closed => unsafe { finish(HEAP.alloc(layout(size)), size) },
            _ => null_mut(),
        }
    }

    fn calloc(&mut self, count: usize, size: usize) -> *mut u8 {
        match count.checked_mul(size).and_then(rounded) {
            Some(size) if !state().closed => unsafe {
                finish(HEAP.alloc_zeroed(layout(size)), size)
            },
            _ => null_mut(),
        }
    }

    unsafe fn dealloc(&mut self, block: *mut u8) {
        if !block.is_null() {
            unsafe { HEAP.dealloc(block.sub(HEADER), layout(size_of_block(block))) }
        }
    }

    unsafe fn realloc(&mut self, block: *mut u8, size: usize) -> *mut u8 {
        if block.is_null() {
            return self.alloc(size);
        }
        let Some(size) = rounded(size) else {
            return null_mut();
        };
        unsafe {
            let held = layout(size_of_block(block));
            finish(
                HEAP.realloc(block.sub(HEADER), held, layout(size).size()),
                size,
            )
        }
    }

    unsafe fn usable_size(block: *mut u8) -> usize {
        if block.is_null() {
            return 0;
        }
        unsafe { size_of_block(block) }
    }
}
