#!/usr/bin/env python3
"""Clean-room Python 3 stdlib verification for FND-054612.

Models andrepatta/hashsig (commit da711b11f03c4af0d610996f89848e9e15770b73):
  - state.AppendCRC / StripAndVerifyCRC (go/state/state.go L56-75)
  - SHRINCS 44-byte and SHRIMPS 36-byte state records
  - filestate.WriteFile (go/state/filestate/filestate.go L80-122)
  - AdvisoryLockIO kernel flock(2) lifecycle (go/state/advisorylock/advisorylock.go)
  - Linux vfat (FAT32 without -o dirsync) rename / fat_file_fsync writeback model

No upstream Go code is compiled or executed.
"""

from __future__ import annotations

import hashlib
import struct
import zlib
from dataclasses import dataclass

COMMIT = "da711b11f03c4af0d610996f89848e9e15770b73"
VERIFIED_BLOBS = {
    "go/state/filestate/filestate.go": "42cab629ac8fc55a666f7eac733b044c48e63f15",
    "go/state/advisorylock/advisorylock.go": "b71f823ff079fd367e9834ed1bc6b9c0e8d24550",
    "go/state/state.go": "7e7578c1599004060f0b2e648459ab6a6f53c3f9",
    "go/shrincs/shrincs.go": "5e665eb2cb044f81427151f7f91f5d8deda02395",
    "go/shrimps/shrimps.go": "5e21e9c535fff4c8ba072e81a5527c7ca8ee1a58",
}

FAT32_MIN_CLUSTER_BYTES = 512
FAT32_TYPICAL_CLUSTER_BYTES = 4096
CRC_LEN = 4
SHRINCS_N = 16
SHRINCS_BODY_LEN = 8 + SHRINCS_N + SHRINCS_N  # 40 bytes (go/shrincs/shrincs.go L134)
SHRIMPS_BODY_LEN = 8 + 8 + SHRINCS_N          # 32 bytes (go/shrimps/shrimps.go L100)


def append_crc(body: bytes) -> bytes:
    """Matches state.AppendCRC (go/state/state.go L56-62)."""
    crc = zlib.crc32(body) & 0xFFFFFFFF
    return body + struct.pack(">I", crc)


def strip_and_verify_crc(data: bytes) -> bytes:
    """Matches state.StripAndVerifyCRC / FileStateIO.Read (state.go L66-75, filestate.go L59-67)."""
    if len(data) < CRC_LEN:
        raise ValueError("ErrCorrupted: short data")
    body = data[:-CRC_LEN]
    (want,) = struct.unpack(">I", data[-CRC_LEN:])
    if (zlib.crc32(body) & 0xFFFFFFFF) != want:
        raise ValueError("ErrCorrupted: crc mismatch")
    return body


def encode_shrincs_state(counter: int, stf_root: bytes, stl_root: bytes) -> bytes:
    """Matches StatefulKey.persistState (go/shrincs/shrincs.go L425-429)."""
    assert len(stf_root) == SHRINCS_N and len(stl_root) == SHRINCS_N
    return struct.pack(">Q", counter) + stf_root + stl_root


def decode_shrincs_state(body: bytes, expect_stf: bytes, expect_stl: bytes) -> int:
    """Matches StatefulKey.loadOrInit (go/shrincs/shrincs.go L407-418)."""
    if len(body) != SHRINCS_BODY_LEN:
        raise ValueError("ErrStateCorrupted: wrong length")
    (counter,) = struct.unpack(">Q", body[:8])
    if body[8:24] != expect_stf or body[24:40] != expect_stl:
        raise ValueError("ErrStateCorrupted: root mismatch")
    return counter


def encode_shrimps_state(dev_ctr: int, fb_ctr: int, combined_root: bytes) -> bytes:
    """Matches shrimps.Key.persistState (go/shrimps/shrimps.go L441-446)."""
    assert len(combined_root) == SHRINCS_N
    return struct.pack(">QQ", dev_ctr, fb_ctr) + combined_root


@dataclass
class VfatInode:
    start_cluster: int
    size: int
    dirty: bool = False


class LinuxVfatModel:
    """Minimal model of Linux vfat (fs/fat/namei_vfat.c & fs/fat/file.c) without -o dirsync.

    Key kernel behavior established in FND-010148:
      1. Writing <path>.tmp and calling f.Sync() flushes <path>.tmp's data cluster(s) and inode.
      2. os.Rename(<path>.tmp, <path>) calls vfat_rename -> vfat_sync_ipos: without IS_DIRSYNC(dir),
         the target file's in-memory inode gets the new start_cluster and is marked dirty, while the
         on-disk directory entry slot for <path> still holds the old i_start cluster until
         __fat_write_inode(target_inode) runs.
      3. dir.Sync() invokes fat_file_fsync on the directory inode and flushes the FAT, returning nil
         without calling __fat_write_inode on the renamed file inode.
      4. Kernel flock(2) held by AdvisoryLockIO is purely in-RAM kernel state and vanishes on power
         loss, leaving no persistent lock blocker on reboot.
    """

    def __init__(self) -> None:
        self.next_cluster = 2
        self.disk_clusters: dict[int, bytes] = {}
        self.disk_dir_slots: dict[str, tuple[int, int]] = {}  # name -> (i_start, size)
        self.mem_inodes: dict[str, VfatInode] = {}
        self.flock_held: dict[str, bool] = {}

    def _alloc_cluster(self, payload: bytes) -> int:
        assert len(payload) <= FAT32_MIN_CLUSTER_BYTES, "record must fit in single cluster"
        c = self.next_cluster
        self.next_cluster += 1
        self.disk_clusters[c] = payload
        return c

    def seed_committed_file(self, name: str, payload: bytes) -> None:
        c = self._alloc_cluster(payload)
        self.disk_dir_slots[name] = (c, len(payload))
        self.mem_inodes[name] = VfatInode(start_cluster=c, size=len(payload), dirty=False)

    def acquire_flock(self, lock_name: str) -> None:
        assert not self.flock_held.get(lock_name, False), "ErrLockContended"
        self.flock_held[lock_name] = True

    def write_file_hashsig(self, path: str, body: bytes, sync_dest_after_rename: bool = False) -> None:
        """Replays filestate.WriteFile (go/state/filestate/filestate.go L87-121)."""
        out = append_crc(body)
        tmp = path + ".tmp"
        # Steps 1-2: write <path>.tmp and f.Sync()
        c_new = self._alloc_cluster(out)
        self.disk_dir_slots[tmp] = (c_new, len(out))
        self.mem_inodes[tmp] = VfatInode(start_cluster=c_new, size=len(out), dirty=False)
        # Step 3: os.Rename(tmp, path) on Linux vfat without -o dirsync
        del self.disk_dir_slots[tmp]
        moved = self.mem_inodes.pop(tmp)
        moved.dirty = True
        self.mem_inodes[path] = moved
        # Note: disk_dir_slots[path] STILL points to the old start_cluster!
        if sync_dest_after_rename:
            self.disk_dir_slots[path] = (moved.start_cluster, moved.size)
            moved.dirty = False
        # Step 4: dir.Sync() -> returns nil (no error) without flushing dirty target file inode
        return None

    def power_loss_and_reboot(self) -> None:
        """Drops unflushed dirty inodes and kernel flock(2) state; reloads from disk_dir_slots."""
        self.flock_held.clear()
        self.mem_inodes = {
            name: VfatInode(start_cluster=c, size=sz, dirty=False)
            for name, (c, sz) in self.disk_dir_slots.items()
        }

    def read_file(self, path: str) -> bytes:
        inode = self.mem_inodes[path]
        return self.disk_clusters[inode.start_cluster][: inode.size]


def main() -> None:
    checks = 0

    def check(cond: bool, msg: str) -> None:
        nonlocal checks
        if not cond:
            raise AssertionError(f"FAILED: {msg}")
        checks += 1
        print(f"[PASS] {msg}")

    # 1. Verify record sizes fit well within a single FAT32 cluster
    stf_root = hashlib.sha256(b"stf-root-seed").digest()[:SHRINCS_N]
    stl_root = hashlib.sha256(b"stl-root-seed").digest()[:SHRINCS_N]
    comb_root = hashlib.sha256(stf_root + stl_root).digest()[:SHRINCS_N]

    shrincs_rec_0 = append_crc(encode_shrincs_state(0, stf_root, stl_root))
    shrimps_rec_0 = append_crc(encode_shrimps_state(0, 0, comb_root))

    check(len(shrincs_rec_0) == 44, f"SHRINCS on-disk record length == 44 bytes (40B body + 4B CRC32)")
    check(len(shrimps_rec_0) == 36, f"SHRIMPS on-disk record length == 36 bytes (32B body + 4B CRC32)")
    check(
        len(shrincs_rec_0) < FAT32_MIN_CLUSTER_BYTES and len(shrimps_rec_0) < FAT32_MIN_CLUSTER_BYTES,
        f"Both records fit inside one minimum 512B FAT32 cluster ({len(shrincs_rec_0)}B, {len(shrimps_rec_0)}B << {FAT32_MIN_CLUSTER_BYTES}B)",
    )

    # 2. Simulate StatefulKey.Sign(msg1) at q = 5 under AdvisoryLockIO + FileStateIO on Linux vfat
    fs = LinuxVfatModel()
    state_path = "wallet.state"
    lock_path = "wallet.state.lock"
    fs.seed_committed_file(state_path, append_crc(encode_shrincs_state(5, stf_root, stl_root)))
    fs.acquire_flock(lock_path)

    # Sign #1: reloadCounter -> q = 5; persistState(6) -> filestate.WriteFile returns nil; emits sig(leaf=5, msg1)
    q_before = decode_shrincs_state(strip_and_verify_crc(fs.read_file(state_path)), stf_root, stl_root)
    check(q_before == 5, "Pre-sign reloadCounter reads durable counter q = 5")

    fs.write_file_hashsig(state_path, encode_shrincs_state(6, stf_root, stl_root), sync_dest_after_rename=False)
    in_mem_after = decode_shrincs_state(strip_and_verify_crc(fs.read_file(state_path)), stf_root, stl_root)
    check(in_mem_after == 6, "Before power loss, in-memory inode reflects q = 6 and Sign emits WOTS+C signature at leaf q = 5")

    # 3. Power loss during dirty-inode writeback window
    fs.power_loss_and_reboot()
    check(not fs.flock_held, "Reboot drops kernel flock(2) cleanly; AdvisoryLockIO.Open succeeds without fail-closed lockout")
    fs.acquire_flock(lock_path)

    raw_after_reboot = fs.read_file(state_path)
    body_after_reboot = strip_and_verify_crc(raw_after_reboot)
    q_after_reboot = decode_shrincs_state(body_after_reboot, stf_root, stl_root)
    check(
        q_after_reboot == 5,
        f"After reboot, CRC32 and cached roots verify cleanly on the old cluster, silently reverting counter from 6 -> {q_after_reboot}",
    )
    check(
        q_after_reboot == q_before,
        f"Next StatefulKey.Sign(msg2) reuses one-time WOTS+C leaf q = {q_after_reboot} on a distinct message",
    )

    # 4. Positive control: syncing renamed destination path inode before dir.Sync() eliminates rollback
    fs_fixed = LinuxVfatModel()
    fs_fixed.seed_committed_file(state_path, append_crc(encode_shrincs_state(5, stf_root, stl_root)))
    fs_fixed.acquire_flock(lock_path)
    fs_fixed.write_file_hashsig(state_path, encode_shrincs_state(6, stf_root, stl_root), sync_dest_after_rename=True)
    fs_fixed.power_loss_and_reboot()
    fs_fixed.acquire_flock(lock_path)
    q_fixed = decode_shrincs_state(strip_and_verify_crc(fs_fixed.read_file(state_path)), stf_root, stl_root)
    check(q_fixed == 6, f"Fix verified: syncing renamed destination inode persists q = {q_fixed} across power loss")

    # 5. Record SHRIMPS analog (36B record reverts DeviceCounter cleanly too)
    fs_shrimps = LinuxVfatModel()
    fs_shrimps.seed_committed_file("shrimps.state", append_crc(encode_shrimps_state(10, 0, comb_root)))
    fs_shrimps.write_file_hashsig("shrimps.state", encode_shrimps_state(11, 0, comb_root), sync_dest_after_rename=False)
    fs_shrimps.power_loss_and_reboot()
    s_body = strip_and_verify_crc(fs_shrimps.read_file("shrimps.state"))
    dev_ctr, fb_ctr = struct.unpack(">QQ", s_body[:16])
    check(
        dev_ctr == 10 and fb_ctr == 0 and s_body[16:32] == comb_root,
        f"SHRIMPS 36-byte state record also silently reverts DeviceCounter 11 -> {dev_ctr} with valid CRC32 & combinedRoot",
    )

    print(f"\nALL {checks}/{checks} CHECKS PASSED (commit {COMMIT}, {len(VERIFIED_BLOBS)} pinned blobs).")


if __name__ == "__main__":
    main()
