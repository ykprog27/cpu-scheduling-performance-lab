"""Flask backend for CPU Scheduling Simulator — Performance Lab.

The Python backend is the single source of truth for all CPU scheduling
calculations. The frontend sends inputs via fetch() and visualizes the JSON
returned by these endpoints.
"""

from __future__ import annotations

import math
import os
from typing import Any, Dict, List, Optional, Tuple

from flask import Flask, jsonify, render_template, request

from algorithms import ALGORITHM_ORDER, ALGORITHMS, get_algorithm_runner, list_algorithm_metadata


BASE_DIR = os.path.dirname(os.path.abspath(__file__))
app = Flask(
    __name__,
    template_folder=os.path.join(BASE_DIR, "templates"),
    static_folder=os.path.join(BASE_DIR, "static"),
)

MAX_PROCESSES = 30
MAX_TOTAL_BURST = 5000
MAX_ARRIVAL_TIME = 5000


class ValidationError(ValueError):
    """Raised when incoming API payload fails server-side validation."""


def _is_strict_int(value: Any) -> bool:
    """Return True if value represents an exact integer (rejecting booleans and floats with decimals)."""
    if isinstance(value, bool):
        return False
    if isinstance(value, int):
        return True
    if isinstance(value, float):
        return value.is_integer() and math.isfinite(value)
    if isinstance(value, str):
        stripped = value.strip()
        if not stripped:
            return False
        try:
            int(stripped)
            return True
        except ValueError:
            return False
    return False


def _to_int(value: Any, field_name: str) -> int:
    if not _is_strict_int(value):
        raise ValidationError(f"{field_name} must be an integer.")
    return int(value) if not isinstance(value, str) else int(value.strip())


def validate_processes(raw_processes: Any) -> List[Dict[str, Any]]:
    """Validate and normalize the incoming process list."""
    if not isinstance(raw_processes, list) or len(raw_processes) == 0:
        raise ValidationError("At least one process is required to run a simulation.")
    if len(raw_processes) > MAX_PROCESSES:
        raise ValidationError(f"Please provide at most {MAX_PROCESSES} processes for responsive visualization.")

    seen_ids = set()
    cleaned: List[Dict[str, Any]] = []
    total_burst = 0

    for idx, item in enumerate(raw_processes):
        if not isinstance(item, dict):
            raise ValidationError(f"Process entry #{idx + 1} must be an object.")

        pid = str(item.get("id", "")).strip()
        if not pid:
            raise ValidationError(f"Process #{idx + 1} must have a non-empty Process ID.")
        if pid.upper() == "IDLE":
            raise ValidationError("'IDLE' is reserved for CPU idle periods. Please choose another Process ID.")
        if pid in seen_ids:
            raise ValidationError(f"Duplicate Process ID detected: '{pid}'. All Process IDs must be unique.")
        seen_ids.add(pid)

        if "arrivalTime" not in item:
            raise ValidationError(f"Process '{pid}' is missing Arrival Time.")
        if "burstTime" not in item:
            raise ValidationError(f"Process '{pid}' is missing Burst Time.")

        arrival = _to_int(item["arrivalTime"], f"Arrival Time for '{pid}'")
        burst = _to_int(item["burstTime"], f"Burst Time for '{pid}'")
        priority = _to_int(item.get("priority", 0), f"Priority for '{pid}'")

        if arrival < 0:
            raise ValidationError(f"Arrival Time for '{pid}' must be non-negative (>= 0).")
        if arrival > MAX_ARRIVAL_TIME:
            raise ValidationError(f"Arrival Time for '{pid}' cannot exceed {MAX_ARRIVAL_TIME}.")
        if burst <= 0:
            raise ValidationError(f"Burst Time for '{pid}' must be greater than zero (> 0).")

        total_burst += burst
        if total_burst > MAX_TOTAL_BURST:
            raise ValidationError(
                f"Total burst time exceeds {MAX_TOTAL_BURST} units. Use smaller burst times for smooth playback."
            )

        cleaned.append(
            {
                "id": pid,
                "arrivalTime": arrival,
                "burstTime": burst,
                "priority": priority,
            }
        )

    return cleaned


def validate_quantum(raw_quantum: Any, required: bool = True) -> int:
    if raw_quantum is None or (isinstance(raw_quantum, str) and raw_quantum.strip() == ""):
        if required:
            raise ValidationError("Time Quantum must be a positive integer.")
        return 2
    quantum = _to_int(raw_quantum, "Time Quantum")
    if quantum <= 0:
        raise ValidationError("Time Quantum must be a positive integer (> 0).")
    return quantum


def validate_aging(raw_aging: Any) -> Tuple[bool, int, int, int]:
    if not raw_aging or not isinstance(raw_aging, dict):
        return False, 5, 1, 0
    enabled = bool(raw_aging.get("enabled", False))
    interval = _to_int(raw_aging.get("interval", 5), "Aging Interval")
    step = _to_int(raw_aging.get("step", 1), "Aging Step")
    min_priority = _to_int(raw_aging.get("minPriority", 0), "Minimum Priority Limit")

    if enabled:
        if interval <= 0:
            raise ValidationError("Aging Interval must be a positive integer (> 0).")
        if step <= 0:
            raise ValidationError("Aging Step must be a positive integer (> 0).")

    return enabled, interval, step, min_priority


# Built-in educational test cases and edge-case verifications.
# Tests with `verified: True` check exact expected values derived from lecture/textbook math.
# Tests with `verified: False` are explicitly labeled as demonstration scenarios.
TEST_CASES: List[Dict[str, Any]] = [
    {
        "id": "convoy-a",
        "name": "FCFS Convoy Effect — Case A",
        "category": "Lecture Benchmark",
        "algorithmId": "FCFS",
        "verified": True,
        "description": "Long job P1 (24) arrives first, blocking short jobs P2 (3) and P3 (3) at t=0.",
        "processes": [
            {"id": "P1", "arrivalTime": 0, "burstTime": 24, "priority": 0},
            {"id": "P2", "arrivalTime": 0, "burstTime": 3, "priority": 0},
            {"id": "P3", "arrivalTime": 0, "burstTime": 3, "priority": 0},
        ],
        "expected": {"metric": "avgWaitingTime", "label": "Average Waiting Time", "value": 17.0, "tolerance": 0.01},
    },
    {
        "id": "convoy-b",
        "name": "FCFS Convoy Effect — Case B",
        "category": "Lecture Benchmark",
        "algorithmId": "FCFS",
        "verified": True,
        "description": "Short jobs P2 (3) and P3 (3) arrive before long job P1 (24) at t=0.",
        "processes": [
            {"id": "P2", "arrivalTime": 0, "burstTime": 3, "priority": 0},
            {"id": "P3", "arrivalTime": 0, "burstTime": 3, "priority": 0},
            {"id": "P1", "arrivalTime": 0, "burstTime": 24, "priority": 0},
        ],
        "expected": {"metric": "avgWaitingTime", "label": "Average Waiting Time", "value": 3.0, "tolerance": 0.01},
    },
    {
        "id": "sjf-standard",
        "name": "SJF — Non-preemptive Selection",
        "category": "Algorithm Verification",
        "algorithmId": "SJF",
        "verified": True,
        "description": "P1 runs 0→7, then P3 (1), P2 (4), and P4 (4) are chosen by shortest burst with FCFS tie-break.",
        "processes": [
            {"id": "P1", "arrivalTime": 0, "burstTime": 7, "priority": 0},
            {"id": "P2", "arrivalTime": 2, "burstTime": 4, "priority": 0},
            {"id": "P3", "arrivalTime": 4, "burstTime": 1, "priority": 0},
            {"id": "P4", "arrivalTime": 5, "burstTime": 4, "priority": 0},
        ],
        "expected": {"metric": "avgWaitingTime", "label": "Average Waiting Time", "value": 4.0, "tolerance": 0.01},
    },
    {
        "id": "srtf-preemption",
        "name": "SRTF — Classic Preemption",
        "category": "Algorithm Verification",
        "algorithmId": "SRTF",
        "verified": True,
        "description": "P1 is preempted at t=1 by P2 (4 < 7). Expected Avg WT = (0 + 2 + 9 + 15) / 4 = 6.50.",
        "processes": [
            {"id": "P1", "arrivalTime": 0, "burstTime": 8, "priority": 0},
            {"id": "P2", "arrivalTime": 1, "burstTime": 4, "priority": 0},
            {"id": "P3", "arrivalTime": 2, "burstTime": 9, "priority": 0},
            {"id": "P4", "arrivalTime": 3, "burstTime": 5, "priority": 0},
        ],
        "expected": {"metric": "avgWaitingTime", "label": "Average Waiting Time", "value": 6.5, "tolerance": 0.01},
    },
    {
        "id": "srtf-no-tie-preempt",
        "name": "SRTF — No Preemption on Equal Remaining Time",
        "category": "Edge Case",
        "algorithmId": "SRTF",
        "verified": True,
        "description": "P1 has 3 remaining when P2 arrives with burst 3 at t=2. No preemption occurs; P1 finishes first, then P2 runs (1 context switch).",
        "processes": [
            {"id": "P1", "arrivalTime": 0, "burstTime": 5, "priority": 0},
            {"id": "P2", "arrivalTime": 2, "burstTime": 3, "priority": 0},
        ],
        "expected": {"metric": "contextSwitches", "label": "Context Switches", "value": 1, "tolerance": 0},
    },
    {
        "id": "rr-standard",
        "name": "Round Robin — Quantum 4",
        "category": "Algorithm Verification",
        "algorithmId": "RR",
        "timeQuantum": 4,
        "verified": True,
        "description": "P1(24), P2(3), P3(3) at t=0 with Q=4. WT: P1=6, P2=4, P3=7 → Avg WT = 5.67.",
        "processes": [
            {"id": "P1", "arrivalTime": 0, "burstTime": 24, "priority": 0},
            {"id": "P2", "arrivalTime": 0, "burstTime": 3, "priority": 0},
            {"id": "P3", "arrivalTime": 0, "burstTime": 3, "priority": 0},
        ],
        "expected": {"metric": "avgWaitingTime", "label": "Average Waiting Time", "value": 5.6667, "tolerance": 0.02},
    },
    {
        "id": "rr-arrival-on-expiry",
        "name": "Round Robin — Arrival Exactly on Quantum Expiry",
        "category": "Edge Case",
        "algorithmId": "RR",
        "timeQuantum": 2,
        "verified": True,
        "description": "P2 arrives at t=2 right as P1's quantum expires. P2 is enqueued before P1 re-enters, so P2 waits 0.",
        "processes": [
            {"id": "P1", "arrivalTime": 0, "burstTime": 4, "priority": 0},
            {"id": "P2", "arrivalTime": 2, "burstTime": 2, "priority": 0},
        ],
        "expected": {"metric": "avgWaitingTime", "label": "Average Waiting Time", "value": 1.0, "tolerance": 0.01},
    },
    {
        "id": "priority-np",
        "name": "Non-preemptive Priority — Standard",
        "category": "Algorithm Verification",
        "algorithmId": "PRIORITY",
        "verified": True,
        "description": "Execution order P2→P5→P1→P3→P4. WT sum = 0+1+6+16+18 = 41 → Avg WT = 8.20.",
        "processes": [
            {"id": "P1", "arrivalTime": 0, "burstTime": 10, "priority": 3},
            {"id": "P2", "arrivalTime": 0, "burstTime": 1, "priority": 1},
            {"id": "P3", "arrivalTime": 0, "burstTime": 2, "priority": 4},
            {"id": "P4", "arrivalTime": 0, "burstTime": 1, "priority": 5},
            {"id": "P5", "arrivalTime": 0, "burstTime": 5, "priority": 2},
        ],
        "expected": {"metric": "avgWaitingTime", "label": "Average Waiting Time", "value": 8.2, "tolerance": 0.01},
    },
    {
        "id": "priority-p-tie",
        "name": "Preemptive Priority — No Preemption on Tie",
        "category": "Edge Case",
        "algorithmId": "PRIORITY_PREEMPTIVE",
        "verified": True,
        "description": "P2 arrives at t=2 with equal priority (2) to running P1. P1 must finish first (1 context switch total).",
        "processes": [
            {"id": "P1", "arrivalTime": 0, "burstTime": 5, "priority": 2},
            {"id": "P2", "arrivalTime": 2, "burstTime": 3, "priority": 2},
        ],
        "expected": {"metric": "contextSwitches", "label": "Context Switches", "value": 1, "tolerance": 0},
    },
    {
        "id": "priority-rr-demo",
        "name": "Priority + RR — Multi-Level Preemption Demo",
        "category": "Demonstration Scenario",
        "algorithmId": "PRIORITY_RR",
        "timeQuantum": 2,
        "verified": False,
        "description": "Equal-priority processes share via Round Robin while a strictly higher-priority arrival at t=3 preempts immediately.",
        "processes": [
            {"id": "P1", "arrivalTime": 0, "burstTime": 5, "priority": 2},
            {"id": "P2", "arrivalTime": 0, "burstTime": 4, "priority": 2},
            {"id": "P3", "arrivalTime": 3, "burstTime": 2, "priority": 1},
            {"id": "P4", "arrivalTime": 1, "burstTime": 3, "priority": 3},
        ],
    },
    {
        "id": "idle-gaps",
        "name": "Initial & Intermediate CPU IDLE Gaps",
        "category": "Edge Case",
        "algorithmId": "FCFS",
        "verified": True,
        "description": "Starts idle from 0→3, runs P1 (3→5), idles 5→9, runs P2 (9→12). Total IDLE = 3 + 4 = 7 units.",
        "processes": [
            {"id": "P1", "arrivalTime": 3, "burstTime": 2, "priority": 0},
            {"id": "P2", "arrivalTime": 9, "burstTime": 3, "priority": 0},
        ],
        "expected": {"metric": "totalIdleTime", "label": "Total IDLE Time", "value": 7, "tolerance": 0},
    },
    {
        "id": "single-process",
        "name": "Single Process Boundary",
        "category": "Edge Case",
        "algorithmId": "SJF",
        "verified": True,
        "description": "One process arriving at t=0 with burst 5 → 0 context switches, 100% CPU utilization.",
        "processes": [
            {"id": "P1", "arrivalTime": 0, "burstTime": 5, "priority": 1},
        ],
        "expected": {"metric": "contextSwitches", "label": "Context Switches", "value": 0, "tolerance": 0},
    },
    {
        "id": "completion-at-arrival",
        "name": "Completion Exactly at Arrival Timestamp",
        "category": "Edge Case",
        "algorithmId": "FCFS",
        "verified": True,
        "description": "P1 completes at t=4 exactly when P2 arrives. Total IDLE time must be 0.",
        "processes": [
            {"id": "P1", "arrivalTime": 0, "burstTime": 4, "priority": 0},
            {"id": "P2", "arrivalTime": 4, "burstTime": 3, "priority": 0},
        ],
        "expected": {"metric": "totalIdleTime", "label": "Total IDLE Time", "value": 0, "tolerance": 0},
    },
    {
        "id": "aging-starvation-demo",
        "name": "Starvation & Aging Mitigation Demo",
        "category": "Demonstration Scenario",
        "algorithmId": "PRIORITY_PREEMPTIVE",
        "aging": {"enabled": True, "interval": 3, "step": 1, "minPriority": 0},
        "verified": False,
        "description": "Low-priority P1 (prio 4) waits behind continuous high-priority arrivals (P2–P7). Without aging, P1 waits until t=24; with aging (interval=3), P1 is boosted to 0 and runs at t=12.",
        "processes": [
            {"id": "P1", "arrivalTime": 0, "burstTime": 4, "priority": 4},
            {"id": "P2", "arrivalTime": 0, "burstTime": 4, "priority": 1},
            {"id": "P3", "arrivalTime": 4, "burstTime": 4, "priority": 1},
            {"id": "P4", "arrivalTime": 8, "burstTime": 4, "priority": 1},
            {"id": "P5", "arrivalTime": 12, "burstTime": 4, "priority": 1},
            {"id": "P6", "arrivalTime": 16, "burstTime": 4, "priority": 1},
            {"id": "P7", "arrivalTime": 20, "burstTime": 4, "priority": 1},
        ],
    },
    # Server-side validation edge cases
    {
        "id": "val-empty",
        "name": "Validation — Empty Process List",
        "category": "Validation Guard",
        "algorithmId": "FCFS",
        "isValidationTest": True,
        "verified": True,
        "description": "Backend must reject empty input rather than dividing by zero.",
        "processes": [],
    },
    {
        "id": "val-dup-id",
        "name": "Validation — Duplicate Process ID",
        "category": "Validation Guard",
        "algorithmId": "FCFS",
        "isValidationTest": True,
        "verified": True,
        "description": "Backend must reject duplicate process identifiers.",
        "processes": [
            {"id": "P1", "arrivalTime": 0, "burstTime": 3, "priority": 0},
            {"id": "P1", "arrivalTime": 1, "burstTime": 2, "priority": 0},
        ],
    },
    {
        "id": "val-neg-arrival",
        "name": "Validation — Negative Arrival Time",
        "category": "Validation Guard",
        "algorithmId": "FCFS",
        "isValidationTest": True,
        "verified": True,
        "description": "Backend must reject negative arrival times.",
        "processes": [
            {"id": "P1", "arrivalTime": -2, "burstTime": 3, "priority": 0},
        ],
    },
    {
        "id": "val-zero-burst",
        "name": "Validation — Zero Burst Time",
        "category": "Validation Guard",
        "algorithmId": "SJF",
        "isValidationTest": True,
        "verified": True,
        "description": "Backend must reject zero or negative burst times.",
        "processes": [
            {"id": "P1", "arrivalTime": 0, "burstTime": 0, "priority": 0},
        ],
    },
    {
        "id": "val-bad-quantum",
        "name": "Validation — Invalid Time Quantum",
        "category": "Validation Guard",
        "algorithmId": "RR",
        "timeQuantum": 0,
        "isValidationTest": True,
        "verified": True,
        "description": "Backend must reject non-positive quantum for Round Robin.",
        "processes": [
            {"id": "P1", "arrivalTime": 0, "burstTime": 4, "priority": 0},
        ],
    },
]


@app.route("/")
def index() -> str:
    return render_template("index.html")


@app.route("/api/health", methods=["GET"])
def api_health():
    return jsonify(
        {
            "status": "ok",
            "service": "CPU Scheduling Simulator — Performance Lab",
            "algorithmsCount": len(ALGORITHM_ORDER),
        }
    )


@app.route("/api/algorithms", methods=["GET"])
def api_algorithms():
    return jsonify({"algorithms": list_algorithm_metadata()})


@app.route("/api/run", methods=["POST"])
def api_run():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Request body must be valid JSON."}), 400

    algorithm_id = str(payload.get("algorithmId", "")).strip().upper()
    if algorithm_id not in ALGORITHMS:
        return jsonify({"error": f"Unknown algorithmId '{algorithm_id}'. Expected one of {', '.join(ALGORITHM_ORDER)}."}), 400

    meta = ALGORITHMS[algorithm_id]

    try:
        processes = validate_processes(payload.get("processes"))
        time_quantum = validate_quantum(payload.get("timeQuantum"), required=meta["requiresQuantum"])
        aging_enabled, aging_interval, aging_step, min_priority = validate_aging(payload.get("aging"))
        runner = get_algorithm_runner(algorithm_id)
        result = runner(
            processes,
            time_quantum=time_quantum,
            aging_enabled=aging_enabled,
            aging_interval=aging_interval,
            aging_step=aging_step,
            min_priority=min_priority,
        )
        return jsonify(result)
    except ValidationError as exc:
        return jsonify({"error": str(exc)}), 400
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@app.route("/api/compare", methods=["POST"])
def api_compare():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Request body must be valid JSON."}), 400

    try:
        processes = validate_processes(payload.get("processes"))
        time_quantum = validate_quantum(payload.get("timeQuantum", 2), required=True)
        aging_enabled, aging_interval, aging_step, min_priority = validate_aging(payload.get("aging"))
    except ValidationError as exc:
        return jsonify({"error": str(exc)}), 400

    comparison_results: List[Dict[str, Any]] = []
    for alg_id in ALGORITHM_ORDER:
        meta = ALGORITHMS[alg_id]
        runner = meta["runner"]
        sim_result = runner(
            processes,
            time_quantum=time_quantum,
            aging_enabled=aging_enabled if meta["supportsAging"] else False,
            aging_interval=aging_interval,
            aging_step=aging_step,
            min_priority=min_priority,
        )
        comparison_results.append(
            {
                "algorithmId": sim_result["algorithmId"],
                "algorithmName": sim_result["algorithmName"],
                "shortName": meta["shortName"],
                "algorithmType": sim_result["algorithmType"],
                "accentColor": meta["accentColor"],
                "criteria": sim_result["criteria"],
                "warnings": sim_result["warnings"],
                "timeline": sim_result["timeline"],
                "results": sim_result["results"],
            }
        )

    return jsonify(
        {
            "timeQuantum": time_quantum,
            "processCount": len(processes),
            "comparisons": comparison_results,
        }
    )


@app.route("/api/test-cases", methods=["GET"])
def api_test_cases():
    return jsonify({"testCases": TEST_CASES})


@app.route("/api/test-cases/run", methods=["POST"])
def api_test_cases_run():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Request body must be valid JSON."}), 400

    test_id = payload.get("testId")
    if test_id == "ALL":
        results = [_execute_test_case(tc) for tc in TEST_CASES]
        return jsonify({"results": results})

    target = next((tc for tc in TEST_CASES if tc["id"] == test_id), None)
    if not target:
        return jsonify({"error": f"Test case '{test_id}' not found."}), 404

    return jsonify(_execute_test_case(target))


def _execute_test_case(tc: Dict[str, Any]) -> Dict[str, Any]:
    """Run a built-in verification test case or validation guard."""
    if tc.get("isValidationTest"):
        try:
            processes = validate_processes(tc.get("processes"))
            alg_id = tc["algorithmId"]
            meta = ALGORITHMS[alg_id]
            validate_quantum(tc.get("timeQuantum"), required=meta["requiresQuantum"])
            # If validation did not raise, the guard test failed.
            return {
                "id": tc["id"],
                "name": tc["name"],
                "algorithmId": alg_id,
                "category": tc["category"],
                "verified": True,
                "expected": "Validation error",
                "actual": "Accepted unexpectedly",
                "status": "FAIL",
                "description": tc["description"],
            }
        except ValidationError as exc:
            return {
                "id": tc["id"],
                "name": tc["name"],
                "algorithmId": tc["algorithmId"],
                "category": tc["category"],
                "verified": True,
                "expected": "Validation error",
                "actual": f"Rejected: {exc}",
                "status": "PASS",
                "description": tc["description"],
            }

    alg_id = tc["algorithmId"]
    runner = get_algorithm_runner(alg_id)
    aging = tc.get("aging", {})
    result = runner(
        tc["processes"],
        time_quantum=tc.get("timeQuantum", 2),
        aging_enabled=bool(aging.get("enabled", False)),
        aging_interval=int(aging.get("interval", 5)),
        aging_step=int(aging.get("step", 1)),
        min_priority=int(aging.get("minPriority", 0)),
    )

    if tc.get("verified") and "expected" in tc:
        exp = tc["expected"]
        actual_val = result["criteria"][exp["metric"]]
        passed = abs(float(actual_val) - float(exp["value"])) <= float(exp["tolerance"])
        return {
            "id": tc["id"],
            "name": tc["name"],
            "algorithmId": alg_id,
            "category": tc["category"],
            "verified": True,
            "expected": f"{exp['label']} = {exp['value']:.2f}",
            "actual": f"{exp['label']} = {actual_val:.2f}",
            "status": "PASS" if passed else "FAIL",
            "description": tc["description"],
            "simulation": result,
        }

    criteria = result["criteria"]
    return {
        "id": tc["id"],
        "name": tc["name"],
        "algorithmId": alg_id,
        "category": tc["category"],
        "verified": False,
        "expected": "Demonstration scenario (no fixed lecture target)",
        "actual": f"Avg WT = {criteria['avgWaitingTime']:.2f}, Switches = {criteria['contextSwitches']}",
        "status": "DEMO",
        "description": tc["description"],
        "simulation": result,
    }


@app.errorhandler(404)
def handle_404(_err):
    if request.path.startswith("/api/"):
        return jsonify({"error": "API endpoint not found."}), 404
    return render_template("index.html"), 404


@app.errorhandler(500)
def handle_500(_err):
    if request.path.startswith("/api/"):
        return jsonify({"error": "Internal server error occurred."}), 500
    return jsonify({"error": "Internal server error occurred."}), 500


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=True)
