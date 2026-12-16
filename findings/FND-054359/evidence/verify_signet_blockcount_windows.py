#!/usr/bin/env python3
"""Deterministic verification of fixed block-count windows under -signetblocktime.

Reproduces the wall-clock shrinkage of fixed 600s-calibrated block-count constants in
shrincsnet/bitcoin-dev @ d8b78453361927175ce9c3c4465bd9294659f26a (PIN-R4-net-node)
under the documented custom signet spacing signetblocktime=150 (doc/p2mr-pqc.md L231-232)
and smaller valid divisors of two weeks (TIMESPAN = 1,209,600 s).

Usage:
  python3 verify_signet_blockcount_windows.py                 # pure arithmetic model
  python3 verify_signet_blockcount_windows.py --repo /path    # also checks git blobs & source lines
"""

import argparse
import re
import subprocess
import sys

COMMIT = "d8b78453361927175ce9c3c4465bd9294659f26a"
TIMESPAN = 14 * 24 * 60 * 60  # 1,209,600 s (src/chainparams.cpp L128)
DEFAULT_SPACING = 10 * 60     # 600 s (src/kernel/chainparams.cpp L522)
SHRINCSNET_SPACING = 150      # 150 s (doc/p2mr-pqc.md L231-232)

MIN_BLOCKS_TO_KEEP = 288                    # src/validation.h L76
DEFAULT_CHECKBLOCKS = 6                     # src/validation.h L77
NODE_NETWORK_LIMITED_MIN_BLOCKS = 288       # src/net_processing.cpp L157
NODE_NETWORK_LIMITED_ALLOW_CONN_BLOCKS = 144  # src/net_processing.cpp L159

EXPECTED_BLOBS = {
    "doc/p2mr-pqc.md": "3b020bd70810c933a4b8315e2915e1bd0ffa10ea",
    "src/chainparams.cpp": "bd45bd37a4cd259f6d081c286c6cfaf9fe4b66a7",
    "src/kernel/chainparams.cpp": "485b51301810b5da4cb362e265fe582821df3d91",
    "src/validation.h": "9ea4b0da4d371ae797e88b19bd3b7d0bb3bca246",
    "src/validation.cpp": "eba2764918c84faf84d79da5546a1df8e25420a5",
    "src/rpc/blockchain.cpp": "4a38e20869ca21293f7144323812c437bd57dd5d",
    "src/net_processing.cpp": "76f352f60a5f509f9ef0d288d16ebf9d71a12fcd",
    "src/init.cpp": "f3b9ea1780440bab2f5b00340681b0da5ba52643",
    "src/protocol.h": "0fd3c59261e27727b6e36666c930d35c82bfe78c",
}


def verify_repo(repo: str) -> None:
    def git_show(relpath: str) -> str:
        r = subprocess.run(
            ["git", "-C", repo, "show", f"{COMMIT}:{relpath}"],
            check=True,
            capture_output=True,
            text=True,
        )
        return r.stdout

    for relpath, expected_blob in EXPECTED_BLOBS.items():
        actual = subprocess.run(
            ["git", "-C", repo, "rev-parse", f"{COMMIT}:{relpath}"],
            check=True,
            capture_output=True,
            text=True,
        ).stdout.strip()
        assert actual == expected_blob, f"{relpath}: {actual} != {expected_blob}"

    val_h = git_show("src/validation.h")
    val_cpp = git_show("src/validation.cpp")
    np_cpp = git_show("src/net_processing.cpp")
    rpc_bc = git_show("src/rpc/blockchain.cpp")
    init_cpp = git_show("src/init.cpp")
    proto_h = git_show("src/protocol.h")
    cp_cpp = git_show("src/chainparams.cpp")
    kcp_cpp = git_show("src/kernel/chainparams.cpp")
    doc_md = git_show("doc/p2mr-pqc.md")

    assert re.search(r"MIN_BLOCKS_TO_KEEP\s*=\s*288\b", val_h)
    assert re.search(r"DEFAULT_CHECKBLOCKS\s*=\s*6\b", val_h)
    assert re.search(r"NODE_NETWORK_LIMITED_MIN_BLOCKS\s*=\s*288\b", np_cpp)
    assert re.search(r"NODE_NETWORK_LIMITED_ALLOW_CONN_BLOCKS\s*=\s*144\b", np_cpp)
    assert "serving the last 288 (2 day) blocks" in proto_h
    assert "TIMESPAN % *value != 0" in cp_cpp
    assert "consensus.nPowTargetSpacing = options.pow_target_spacing.value_or(10 * 60);" in kcp_cpp
    assert "signetblocktime=150" in doc_md

    # Verify spacing-aware callers and unscaled block-count comparisons
    assert "m_chain.Height() - static_cast<int>(MIN_BLOCKS_TO_KEEP)" in val_cpp
    assert "pindex->nHeight > ActiveHeight() + int(MIN_BLOCKS_TO_KEEP)" in val_cpp
    assert "height > chainHeight - MIN_BLOCKS_TO_KEEP" in rpc_bc
    assert "options.check_blocks > MIN_BLOCKS_TO_KEEP" in init_cpp
    assert "options.check_blocks = args.GetIntArg(\"-checkblocks\", DEFAULT_CHECKBLOCKS);" in init_cpp
    assert "request.params[1].isNull() ? DEFAULT_CHECKBLOCKS" in rpc_bc
    assert "m_best_block_time.load()).count() / m_chainparams.GetConsensus().nPowTargetSpacing" in np_cpp
    assert "ApproximateBestBlockDepth() < NODE_NETWORK_LIMITED_ALLOW_CONN_BLOCKS" in np_cpp
    assert "static_cast<int>(NODE_NETWORK_LIMITED_MIN_BLOCKS) - 2" in np_cpp
    assert "(int)NODE_NETWORK_LIMITED_MIN_BLOCKS + 2" in np_cpp
    assert "MIN_BLOCKS_TO_KEEP - 3600 / m_chainparams.GetConsensus().nPowTargetSpacing" in np_cpp
    print(f"REPO_CHECK PASS: all {len(EXPECTED_BLOBS)} blobs and 19 source patterns verified at {COMMIT[:8]}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", help="Optional path to shrincsnet/bitcoin-dev git checkout")
    args = ap.parse_args()

    if args.repo:
        verify_repo(args.repo)

    # Verify -signetblocktime divisibility checks
    for s in (600, 150, 60, 30, 15):
        assert 0 < s <= TIMESPAN and TIMESPAN % s == 0

    windows = [
        ("GetPruneRange retention (MIN_BLOCKS_TO_KEEP)", MIN_BLOCKS_TO_KEEP),
        ("pruneblockchain RPC floor (MIN_BLOCKS_TO_KEEP)", MIN_BLOCKS_TO_KEEP),
        ("fTooFarAhead height margin (MIN_BLOCKS_TO_KEEP)", MIN_BLOCKS_TO_KEEP),
        ("NODE_NETWORK_LIMITED fetch cap (MIN_BLOCKS - 2)", NODE_NETWORK_LIMITED_MIN_BLOCKS - 2),
        ("NODE_NETWORK_LIMITED serve cap (MIN_BLOCKS + 2)", NODE_NETWORK_LIMITED_MIN_BLOCKS + 2),
        ("NODE_NETWORK_LIMITED peer conn (ALLOW_CONN_BLOCKS)", NODE_NETWORK_LIMITED_ALLOW_CONN_BLOCKS),
        ("Startup / verifychain check depth (DEFAULT_CHECKBLOCKS)", DEFAULT_CHECKBLOCKS),
    ]

    print(f"{'Window':56s} {'Blks':>5s} {'@600s':>8s} {'@150s':>8s} {'@60s':>8s} {'Ratio':>6s}")
    for label, blks in windows:
        h600 = blks * DEFAULT_SPACING / 3600.0
        h150 = blks * SHRINCSNET_SPACING / 3600.0
        h60 = blks * 60 / 3600.0
        ratio = h600 / h150
        assert abs(ratio - 4.0) < 1e-12
        print(f"{label:56s} {blks:5d} {h600:7.2f}h {h150:7.2f}h {h60:7.2f}h {ratio:5.2f}x")

    # Verify mixed scaled-deduction / unscaled-base GETBLOCKS window (net_processing.cpp:4543)
    gb_blks_600 = MIN_BLOCKS_TO_KEEP - (3600 // DEFAULT_SPACING)
    gb_blks_150 = MIN_BLOCKS_TO_KEEP - (3600 // SHRINCSNET_SPACING)
    gb_blks_60 = MIN_BLOCKS_TO_KEEP - (3600 // 60)
    gb_h600 = gb_blks_600 * DEFAULT_SPACING / 3600.0
    gb_h150 = gb_blks_150 * SHRINCSNET_SPACING / 3600.0
    gb_h60 = gb_blks_60 * 60 / 3600.0
    gb_ratio = gb_h600 / gb_h150
    assert (gb_blks_600, gb_blks_150, gb_blks_60) == (282, 264, 228)
    assert abs(gb_h600 - 47.0) < 1e-12 and abs(gb_h150 - 11.0) < 1e-12
    assert abs(gb_ratio - (47.0 / 11.0)) < 1e-12
    print(
        f"{'GETBLOCKS nPrunedBlocksLikelyToHave (288 - 3600/S)':56s} "
        f"{gb_blks_150:5d} {gb_h600:7.2f}h {gb_h150:7.2f}h {gb_h60:7.2f}h {gb_ratio:5.2f}x"
    )

    # Verify ApproximateBestBlockDepth() < NODE_NETWORK_LIMITED_ALLOW_CONN_BLOCKS (net_processing.cpp:1443,1871)
    # 6h 0m (21,600s) offline: depth = 21600 // 600 = 36 (<144, allows limited) vs 21600 // 150 = 144 (NOT <144, rejects limited)
    offline_6h = 6 * 3600
    depth_600 = offline_6h // DEFAULT_SPACING
    depth_150 = offline_6h // SHRINCSNET_SPACING
    assert depth_600 == 36 and depth_600 < NODE_NETWORK_LIMITED_ALLOW_CONN_BLOCKS
    assert depth_150 == 144 and not (depth_150 < NODE_NETWORK_LIMITED_ALLOW_CONN_BLOCKS)
    # 23h 59m (86,340s) offline: still allowed at 600s (depth 143 < 144), rejected at 150s (depth 575 >= 144)
    offline_23h59m = 23 * 3600 + 59 * 60
    assert (offline_23h59m // DEFAULT_SPACING) == 143 < NODE_NETWORK_LIMITED_ALLOW_CONN_BLOCKS
    assert (offline_23h59m // SHRINCSNET_SPACING) == 575 >= NODE_NETWORK_LIMITED_ALLOW_CONN_BLOCKS
    print(
        f"OFFLINE_6H_BOUNDARY PASS: depth@600s={depth_600} (<144 allow), "
        f"depth@150s={depth_150} (>=144 reject NODE_NETWORK_LIMITED)"
    )

    # Verify exact wall-clock key values at 150s
    assert MIN_BLOCKS_TO_KEEP * SHRINCSNET_SPACING == 43200  # 12.0 h
    assert NODE_NETWORK_LIMITED_ALLOW_CONN_BLOCKS * SHRINCSNET_SPACING == 21600  # 6.0 h
    assert DEFAULT_CHECKBLOCKS * SHRINCSNET_SPACING == 900  # 15 min
    print("ALL_CHECKS_PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
