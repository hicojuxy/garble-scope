"""Fast tests for the netlist evaluator. No synthesis tool needed."""
import unittest
from sweep import analyze


def majority(lut="11101000"):
    return {
        "ports": {"samples": {"bits": [2, 3, 4]}, "bit_out": {"bits": [5]}},
        "cells": {"majority": {
            "type": "$lut", "connections": {"A": [2, 3, 4], "Y": [5]},
            "parameters": {"LUT": lut},
        }},
    }


class TestVoter(unittest.TestCase):
    def test_three_samples(self):
        # One inverted sample cannot change a three-input majority.
        self.assertEqual(analyze(majority(), 3), {
            "luts": 1, "depth": 1, "transitions": 13, "patterns": 8,
        })

    def test_corrupt_single_truth_table_bit(self):
        # Bit 3 is input 011: two highs must win.
        with self.assertRaisesRegex(ValueError, "samples=011"):
            analyze(majority("11100000"), 3)

    def test_two_level_network(self):
        design = majority()
        gate = design["cells"]["majority"]
        gate["connections"]["A"][0] = 6
        # Move the first input through an inverter. The second LUT consumes its inverse.
        design["cells"]["inv"] = {
            "type": "$lut", "connections": {"A": [2], "Y": [6]},
            "parameters": {"LUT": "01"},
        }
        gate["parameters"]["LUT"] = "11010100"
        result = analyze(design, 3)
        self.assertEqual((result["luts"], result["depth"]), (2, 2))

    def test_reject_wrong_width(self):
        with self.assertRaisesRegex(ValueError, "Width mismatch"):
            analyze(majority(), 5)


if __name__ == "__main__":
    unittest.main()
