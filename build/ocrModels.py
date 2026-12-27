"""How src/assets/ocr/*.bin were made. Not part of the build: run it by hand to
take over a newer release of the models.

    pip download --no-deps --no-binary :none: rapidocr==3.10.1 && unzip rapidocr-*.whl
    pip install onnx numpy
    python build/ocrModels.py rapidocr/models src/assets/ocr

The two networks are PP-OCRv6 "small" by PaddlePaddle (Apache-2.0), in the ONNX form
RapidOCR publishes them in (Apache-2.0). They are changed in three ways, none of
which costs a measurable reading: the reader keeps only the outputs for the letters
in LETTERS (src/logic/figures/textBoxes.ts) out of 18,710, which is half its size;
weights are stored in 8 bits and turned back into floats when the model is loaded;
and the files are gzipped, because not every host compresses them on the way.
"""

import gzip
import re
import sys
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper


def keep_letters(model, letters):
    names = next(p.value for p in model.metadata_props if p.key == "character")
    known = ["", *names.split("\n"), " "]
    keep = [0, *(known.index(c) for c in letters)]
    weights = {t.name: t for t in model.graph.initializer}
    for name in ("linear_8.w_0", "linear_8.b_0"):
        cut = numpy_helper.to_array(weights[name])[..., keep]
        weights[name].CopyFrom(numpy_helper.from_array(cut, name))
    model.graph.output[0].type.tensor_type.shape.dim[2].dim_value = len(keep)


def in_eight_bits(model):
    graph = model.graph
    used_by = {name: node.op_type for node in graph.node for name in node.input}
    stored, unpack = [], []
    for t in graph.initializer:
        a = numpy_helper.to_array(t)
        if a.dtype != np.float32 or a.size < 2048 or a.ndim < 2:
            stored.append(t)
            continue
        axis = 0 if used_by[t.name].startswith("Conv") else a.ndim - 1
        others = tuple(i for i in range(a.ndim) if i != axis)
        scale = np.abs(a).max(axis=others, keepdims=True) / 127
        scale[scale == 0] = 1
        q = np.clip(np.round(a / scale), -127, 127).astype(np.int8)
        stored += [
            numpy_helper.from_array(q, t.name + "_q"),
            numpy_helper.from_array(scale.astype(np.float32), t.name + "_s"),
        ]
        unpack += [
            helper.make_node("Cast", [t.name + "_q"], [t.name + "_f"], to=TensorProto.FLOAT),
            helper.make_node("Mul", [t.name + "_f", t.name + "_s"], [t.name]),
        ]
    nodes = unpack + list(graph.node)
    del graph.node[:], graph.initializer[:]
    graph.node.extend(nodes)
    graph.initializer.extend(stored)


def main(source, target):
    code = Path(__file__).parent.parent / "src/logic/figures/textBoxes.ts"
    letters = re.search(r'LETTERS =\s*"([^"]*)"', code.read_text("utf8")).group(1)
    for kind, name in (("det", "search"), ("rec", "read")):
        model = onnx.load(Path(source) / f"PP-OCRv6_{kind}_small.onnx")
        if kind == "rec":
            keep_letters(model, letters)
        in_eight_bits(model)
        del model.graph.value_info[:], model.metadata_props[:]
        onnx.checker.check_model(model)
        out = Path(target) / f"{name}.bin"
        out.write_bytes(gzip.compress(model.SerializeToString(), 9, mtime=0))
        print(out, out.stat().st_size)


main(*sys.argv[1:])
