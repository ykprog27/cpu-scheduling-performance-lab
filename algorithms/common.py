"""Shared helpers for CPU scheduling simulations.

All seven scheduling algorithms reuse these utilities so that:
- Original input data is never mutated.
- Context switches follow one documented convention across every algorithm.
- Timeline segments, simulation step snapshots, and criteria calculations are identical.
- JSON output matches the exact schema expected by the Flask API and frontend.

Context Switch Convention:
- Initial dispatch is NOT counted as a context switch.
- A context switch IS counted when execution moves from one real process to a
  different real process (even if an IDLE period occurred in between).
- Entering or leaving IDLE is NOT itself a context switch.
- A process continuing execution without another process running in between
  counts as zero context switches.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional


IDLE_ID = "IDLE"


def prepare_processes(raw_processes: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Return deep-copied, normalized process records without mutating input."""
    prepared: List[Dict[str, Any]] = []
    for index, proc in enumerate(raw_processes):
        arrival = int(proc["arrivalTime"])
        burst = int(proc["burstTime"])
        priority = int(proc.get("priority", 0))
        prepared.append(
            {
                "id": str(proc["id"]).strip(),
                "arrivalTime": arrival,
                "burstTime": burst,
                "remainingTime": burst,
                "priority": priority,
                "effectivePriority": priority,
                "inputOrder": index,
                "state": "NOT_ARRIVED",
                "firstStartTime": None,
                "completionTime": None,
                "waitingInQueue": 0,
                "totalWaited": 0,
            }
        )
    return prepared


def snapshot_process_states(processes: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Build a JSON-serializable snapshot of every process in original input order."""
    ordered = sorted(processes, key=lambda p: p["inputOrder"])
    return [
        {
            "id": p["id"],
            "arrivalTime": p["arrivalTime"],
            "burstTime": p["burstTime"],
            "remainingTime": p["remainingTime"],
            "priority": p["priority"],
            "effectivePriority": p["effectivePriority"],
            "state": p["state"],
            "waitingInQueue": p["waitingInQueue"],
            "totalWaited": p["totalWaited"],
            "firstStartTime": p["firstStartTime"],
            "completionTime": p["completionTime"],
        }
        for p in ordered
    ]


def copy_timeline(timeline: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Return a shallow copy of timeline segment dicts for step snapshots."""
    return [dict(seg) for seg in timeline]


def append_timeline_segment(
    timeline: List[Dict[str, Any]],
    process_id: str,
    start: int,
    end: int,
    reason: str,
) -> None:
    """Append a timeline segment, merging adjacent segments for the same process."""
    if end <= start:
        return

    if timeline and timeline[-1]["processId"] == process_id and timeline[-1]["end"] == start:
        timeline[-1]["end"] = end
        timeline[-1]["duration"] = end - timeline[-1]["start"]
        return

    timeline.append(
        {
            "processId": process_id,
            "start": start,
            "end": end,
            "duration": end - start,
            "reason": reason,
        }
    )


class ContextSwitchTracker:
    """Tracks context switches between real processes using the global convention."""

    def __init__(self) -> None:
        self.last_real_pid: Optional[str] = None
        self.count: int = 0

    def record_dispatch(self, process_id: str) -> bool:
        """Record a real process taking the CPU. Returns True if a switch occurred."""
        switched = False
        if self.last_real_pid is not None and self.last_real_pid != process_id:
            self.count += 1
            switched = True
        self.last_real_pid = process_id
        return switched


class StepRecorder:
    """Collects ordered simulation step snapshots for local frontend playback."""

    def __init__(self) -> None:
        self.steps: List[Dict[str, Any]] = []

    def record(
        self,
        time: int,
        event_type: str,
        running_process: Optional[str],
        ready_queue: List[str],
        processes: List[Dict[str, Any]],
        timeline: List[Dict[str, Any]],
        explanation: str,
        context_switches_so_far: int,
    ) -> None:
        self.steps.append(
            {
                "stepIndex": len(self.steps),
                "time": time,
                "eventType": event_type,
                "runningProcess": running_process,
                "readyQueue": list(ready_queue),
                "processStates": snapshot_process_states(processes),
                "timelineSoFar": copy_timeline(timeline),
                "explanation": explanation,
                "contextSwitchesSoFar": context_switches_so_far,
            }
        )


def build_result(
    algorithm_id: str,
    algorithm_name: str,
    algorithm_type: str,
    processes: List[Dict[str, Any]],
    timeline: List[Dict[str, Any]],
    steps: List[Dict[str, Any]],
    context_switches: int,
    warnings: Optional[List[str]] = None,
    extra: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Compute per-process metrics and global scheduling criteria."""
    ordered = sorted(processes, key=lambda p: p["inputOrder"])
    results: List[Dict[str, Any]] = []

    total_tat = 0
    total_wt = 0
    total_rt = 0
    total_busy = 0
    max_completion = 0

    for p in ordered:
        arrival = p["arrivalTime"]
        burst = p["burstTime"]
        first_start = p["firstStartTime"]
        completion = p["completionTime"]

        tat = completion - arrival
        wt = tat - burst
        rt = first_start - arrival

        total_tat += tat
        total_wt += wt
        total_rt += rt
        total_busy += burst
        if completion > max_completion:
            max_completion = completion

        results.append(
            {
                "id": p["id"],
                "arrivalTime": arrival,
                "burstTime": burst,
                "priority": p["priority"],
                "finalEffectivePriority": p["effectivePriority"],
                "firstStartTime": first_start,
                "completionTime": completion,
                "turnaroundTime": tat,
                "waitingTime": wt,
                "responseTime": rt,
            }
        )

    n = len(ordered)
    total_elapsed = max_completion
    total_idle = total_elapsed - total_busy

    cpu_utilization = (total_busy / total_elapsed) * 100.0 if total_elapsed > 0 else 0.0
    throughput = n / total_elapsed if total_elapsed > 0 else 0.0

    response: Dict[str, Any] = {
        "algorithmId": algorithm_id,
        "algorithmName": algorithm_name,
        "algorithmType": algorithm_type,
        "timeline": timeline,
        "steps": steps,
        "results": results,
        "criteria": {
            "cpuUtilization": cpu_utilization,
            "throughput": throughput,
            "avgTurnaroundTime": total_tat / n if n > 0 else 0.0,
            "avgWaitingTime": total_wt / n if n > 0 else 0.0,
            "avgResponseTime": total_rt / n if n > 0 else 0.0,
            "totalBusyTime": total_busy,
            "totalIdleTime": total_idle,
            "totalElapsedTime": total_elapsed,
            "contextSwitches": context_switches,
        },
        "warnings": list(warnings) if warnings else [],
    }
    if extra:
        response.update(extra)
    return response


def tie_break_arrival(proc: Dict[str, Any]) -> tuple:
    """Standard FCFS tie-breaker: earlier arrival time, then input order."""
    return (proc["arrivalTime"], proc["inputOrder"])


def mark_arrivals_at_time(
    processes: List[Dict[str, Any]],
    current_time: int,
    arrived_ids: set,
) -> List[Dict[str, Any]]:
    """Return newly arrived processes at `current_time`, ordered by input order."""
    newly_arrived = [
        p
        for p in processes
        if p["id"] not in arrived_ids and p["arrivalTime"] <= current_time
    ]
    newly_arrived.sort(key=lambda p: (p["arrivalTime"], p["inputOrder"]))
    for p in newly_arrived:
        arrived_ids.add(p["id"])
        p["state"] = "READY"
    return newly_arrived
