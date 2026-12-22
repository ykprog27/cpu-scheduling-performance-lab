"""Round Robin (RR) — Preemptive Time-Sharing CPU Scheduling.

Rules:
- Requires a positive integer Time Quantum.
- Maintains a FIFO Ready Queue.
- Each dispatched process runs for at most one quantum.
- At a timestamp where new processes arrive exactly as a quantum expires,
  newly arrived processes are enqueued FIRST, then the expired process is
  re-enqueued at the back of the queue.
- If a process's quantum expires and the Ready Queue is empty, it continues
  running without an unnecessary context switch.
"""

from __future__ import annotations

from collections import deque
from typing import Any, Deque, Dict, List, Optional

from .common import (
    IDLE_ID,
    ContextSwitchTracker,
    StepRecorder,
    append_timeline_segment,
    build_result,
    mark_arrivals_at_time,
    prepare_processes,
)


def run_round_robin(
    raw_processes: List[Dict[str, Any]],
    time_quantum: int = 2,
    **_: Any,
) -> Dict[str, Any]:
    if not isinstance(time_quantum, int) or isinstance(time_quantum, bool) or time_quantum <= 0:
        raise ValueError("Time quantum must be a positive integer for Round Robin.")

    processes = prepare_processes(raw_processes)
    max_burst = max(p["burstTime"] for p in processes)
    warnings: List[str] = []

    if time_quantum == 1 and max_burst > 2:
        warnings.append(
            "Time quantum is 1. Very small quantums can cause frequent context switches and high scheduling overhead."
        )
    if time_quantum >= max_burst:
        warnings.append(
            f"Time quantum ({time_quantum}) is greater than or equal to the largest burst time ({max_burst}). "
            "Round Robin behaves similarly to FCFS for this workload."
        )

    timeline: List[Dict[str, Any]] = []
    recorder = StepRecorder()
    switches = ContextSwitchTracker()
    arrived_ids: set = set()
    ready_queue: Deque[Dict[str, Any]] = deque()

    running: Optional[Dict[str, Any]] = None
    quantum_used = 0
    completed_count = 0
    total_processes = len(processes)
    current_time = 0
    idle_active = False

    while completed_count < total_processes:
        # 1. Enqueue all newly arrived processes FIRST so they precede any expiring process.
        newly = mark_arrivals_at_time(processes, current_time, arrived_ids)
        for p in newly:
            ready_queue.append(p)
            recorder.record(
                time=current_time,
                event_type="ARRIVAL",
                running_process=running["id"] if running else None,
                ready_queue=[q["id"] for q in ready_queue],
                processes=processes,
                timeline=timeline,
                explanation=(
                    f"Process {p['id']} arrived at time {current_time} (burst {p['burstTime']}) and joined the back of the FIFO Ready Queue."
                ),
                context_switches_so_far=switches.count,
            )

        # 2. Check completion before quantum expiration.
        if running is not None and running["remainingTime"] == 0:
            running["completionTime"] = current_time
            running["state"] = "COMPLETED"
            finished_id = running["id"]
            running = None
            quantum_used = 0
            completed_count += 1

            recorder.record(
                time=current_time,
                event_type="COMPLETION",
                running_process=None,
                ready_queue=[q["id"] for q in ready_queue],
                processes=processes,
                timeline=timeline,
                explanation=f"Process {finished_id} completed execution at time {current_time}.",
                context_switches_so_far=switches.count,
            )
            if completed_count == total_processes:
                break

        # 3. Check time-quantum expiration.
        if running is not None and quantum_used >= time_quantum:
            if ready_queue:
                expired = running
                expired["state"] = "READY"
                ready_queue.append(expired)
                running = None
                quantum_used = 0

                recorder.record(
                    time=current_time,
                    event_type="QUANTUM_EXPIRED",
                    running_process=None,
                    ready_queue=[q["id"] for q in ready_queue],
                    processes=processes,
                    timeline=timeline,
                    explanation=(
                        f"Time quantum ({time_quantum}) expired for {expired['id']} at time {current_time} "
                        f"({expired['remainingTime']} remaining). {expired['id']} is returned to the back of the Ready Queue "
                        "(after any processes arriving at this timestamp)."
                    ),
                    context_switches_so_far=switches.count,
                )
            else:
                # Only ready process: continue executing with no context switch.
                quantum_used = 0
                recorder.record(
                    time=current_time,
                    event_type="QUANTUM_EXPIRED",
                    running_process=running["id"],
                    ready_queue=[],
                    processes=processes,
                    timeline=timeline,
                    explanation=(
                        f"Time quantum ({time_quantum}) expired for {running['id']} at time {current_time}, "
                        "but the Ready Queue is empty. It continues executing with no context switch."
                    ),
                    context_switches_so_far=switches.count,
                )

        # 4. Dispatch next ready process if CPU is free, or record IDLE.
        if running is None:
            if ready_queue:
                running = ready_queue.popleft()
                running["state"] = "RUNNING"
                if running["firstStartTime"] is None:
                    running["firstStartTime"] = current_time
                quantum_used = 0
                switched = switches.record_dispatch(running["id"])
                idle_active = False
                switch_note = " (context switch)" if switched else ""

                recorder.record(
                    time=current_time,
                    event_type="DISPATCH",
                    running_process=running["id"],
                    ready_queue=[q["id"] for q in ready_queue],
                    processes=processes,
                    timeline=timeline,
                    explanation=(
                        f"Process {running['id']} is dispatched from the front of the Ready Queue at time "
                        f"{current_time}{switch_note} for up to {time_quantum} unit(s)."
                    ),
                    context_switches_so_far=switches.count,
                )
            else:
                if not idle_active:
                    idle_active = True
                    recorder.record(
                        time=current_time,
                        event_type="IDLE",
                        running_process=None,
                        ready_queue=[],
                        processes=processes,
                        timeline=timeline,
                        explanation=f"CPU becomes IDLE at time {current_time} because the Ready Queue is empty.",
                        context_switches_so_far=switches.count,
                    )
                append_timeline_segment(
                    timeline,
                    IDLE_ID,
                    current_time,
                    current_time + 1,
                    "No process was ready to execute.",
                )
                current_time += 1
                continue

        # 5. Execute for 1 time unit.
        reason = f"{running['id']} ran in Round Robin turn (time quantum {time_quantum})."
        append_timeline_segment(timeline, running["id"], current_time, current_time + 1, reason)
        running["remainingTime"] -= 1
        quantum_used += 1
        current_time += 1

    recorder.record(
        time=current_time,
        event_type="SIMULATION_END",
        running_process=None,
        ready_queue=[],
        processes=processes,
        timeline=timeline,
        explanation=f"All {total_processes} processes completed by time {current_time}.",
        context_switches_so_far=switches.count,
    )

    return build_result(
        algorithm_id="RR",
        algorithm_name="Round Robin",
        algorithm_type="Preemptive",
        processes=processes,
        timeline=timeline,
        steps=recorder.steps,
        context_switches=switches.count,
        warnings=warnings,
        extra={"timeQuantum": time_quantum},
    )
