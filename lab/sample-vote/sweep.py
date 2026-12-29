"""Compare UART sample voters on generic 4-input LUTs. Standard library only."""
import argparse
import json
import shutil
import subprocess
import tempfile
from functools import lru_cache
from pathlib import Path

HERE = Path(__file__).resolve().parent
WIDTHS = (3, 5, 7, 9, 11, 13, 15)
TOPS = ("vote_count", "vote_threshold")


def build(tool, top, width, tmp):
    if top not in TOPS or width not in WIDTHS:
        raise ValueError((top, width))
    script = (
        f"read_verilog -sv vote.v; chparam -set N {width} {top}; "
        f"hierarchy -check -top {top}; proc; flatten; opt; techmap; opt; "
        "abc -lut 4; clean; check -assert; write_json mapped.json"
    )
    subprocess.run([tool, "-q", "-p", script], check=True, cwd=tmp)
    return json.loads((tmp / "mapped.json").read_text())["modules"][top]


def netlist(mod):
    cells = {}
    for c in mod["cells"].values():
        if c["type"] != "$lut":
            raise ValueError(f"Unexpected cell {c['type']}")
        a = c["connections"]["A"]
        y, = c["connections"]["Y"]
        if len(a) > 4 or y in cells:
            raise ValueError("Not a single-driver LUT4 netlist")
        cells[y] = a, int(c["parameters"]["LUT"], 2)
    return cells


def analyze(mod, width):
    """One Python integer holds the complete truth table of one net."""
    sources = mod["ports"]["samples"]["bits"]
    sink, = mod["ports"]["bit_out"]["bits"]
    if len(sources) != width:
        raise ValueError("Width mismatch")
    vectors = 1 << width
    mask = (1 << vectors) - 1
    # For sample i: 2**i zeros, 2**i ones, repeated.
    vals = {pin: mask // ((1 << (1 << i)) + 1) << (1 << i)
            for i, pin in enumerate(sources)}
    vals.update({"0": 0, "1": mask})
    cells = netlist(mod)

    @lru_cache(None)
    def evaluate(net):
        if net in vals:
            return vals[net], 0
        pins, table = cells[net]
        children = [evaluate(x) for x in pins]
        out = 0
        for addr in range(1 << len(pins)):
            if (table >> addr) & 1:
                where = mask
                for j, (truth, _) in enumerate(children):
                    where &= truth if (addr >> j) & 1 else mask ^ truth
                out |= where
        return out, 1 + max(depth for _, depth in children)

    truth, depth = evaluate(sink)
    # The oracle uses integer population count, independently of both RTLs.
    for x in range(vectors):
        if (truth >> x) & 1 != int(x.bit_count() > width // 2):
            raise ValueError(f"Mismatch at N={width}, samples={x:0{width}b}")

    # Trace of centered windows for three 8N1 frames, least significant bit first.
    # The fifth data bit gets a short pulse at its center, once per frame.
    stream = []
    for byte in (0x55, 0x00, 0xFF):
        for pos, level in enumerate([0] + [(byte >> j) & 1 for j in range(8)] + [1]):
            pattern = (vectors - 1) if level else 0
            if pos == 5:
                pattern ^= 1 << (width // 2)
            stream.append(pattern)
    changes = 0
    for node in cells:
        col, _ = evaluate(node)
        changes += sum(((col >> a) ^ (col >> b)) & 1
                       for a, b in zip(stream, stream[1:]))
    return dict(luts=len(cells), depth=depth, transitions=changes, patterns=vectors)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--yosys", default=shutil.which("yowasp-yosys") or "yosys")
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()
    tool = shutil.which(args.yosys)
    if not tool:
        ap.error("Install Yosys + ABC or yowasp-yosys first")
    tool = str(Path(tool).resolve())
    version = subprocess.check_output([tool, "-V"], text=True).strip()
    if "," in version and "(" in version:
        version = version.split(",", 1)[0] + ")"
    rows = []
    with tempfile.TemporaryDirectory() as folder:
        tmp = Path(folder)
        shutil.copyfile(HERE / "vote.v", tmp / "vote.v")
        for n in WIDTHS:
            for top in TOPS:
                data = analyze(build(tool, top, n, tmp), n)
                rows.append(dict(n=n, rtl=top, **data))
    if args.json:
        print(json.dumps(dict(tool=version, rows=rows), indent=2))
        return
    print(version)
    print(" N  design           LUT4  depth  transitions  checked")
    for row in rows:
        print("{n:2}  {rtl:15}  {luts:4}  {depth:5}  {transitions:11}  {patterns:7}".format(**row))
    print(f"Exhaustive checks passed: {sum(r['patterns'] for r in rows):,}")


if __name__ == "__main__":
    main()
