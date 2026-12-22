"""Priority with Round Robin — Preemptive Multi-Level Priority Queue.

Rules:
- Always execute from the highest-priority non-empty queue (smallest priority number).
- Processes with equal priority share the CPU in FIFO Round Robin order.
- Each priority level maintains its own FIFO queue.
- If a strictly higher-priority process arrives during execution, preempt the
  current process immediately and return it to the back of its priority queue.
- Documented Quantum Policy: An interrupted process starts with a FRESH full time
  quantum when later rescheduled (it does not carry over partial ticks).
- If a quantum expires while NO other process is ready at the same (or higher)
  priority level, the running process continues with ZERO unnecessary context switches.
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


def _flatten_queues(queues: Dict[int, Deque[Dict[str, Any]]]) -> List[str]:
    ordered: List[str] = []
    for prio in sorted(queues.keys()):
        for p in queues[prio]:
            ordered.append(p["id"])
    return ordered


def _highest_active_priority(queues: Dict[int, Deque[Dict[str, Any]]]) -> Optional[int]:
    active = [prio for prio, q in queues.items() if q]
    return min(active) if active else None


def run_priority_rr(
    raw_processes: List[Dict[str, Any]],
    time_quantum: int = 2,
    **_: Any,
) -> Dict[str, Any]:
    if not isinstance(time_quantum, int) or isinstance(time_quantum, bool) or time_quantum <= 0:
        raise ValueError("Time quantum must be a positive integer for Priority with Round Robin.")

    processes = prepare_processes(raw_processes)
    max_burst = max(p["burstTime"] for p in processes)
    warnings: List[str] = []

    if time_quantum == 1 and max_burst > 2:
        warnings.append(
            "Time quantum is 1. Equal-priority processes will switch every tick, increasing context-switch overhead."
        )
    if time_quantum >= max_burst:
        warnings.append(
            f"Time quantum ({time_quantum}) is >= max burst ({max_burst}). Equal-priority groups behave like FCFS."
        )

    timeline: List[Dict[str, Any]] = []
    recorder = StepRecorder()
    switches = ContextSwitchTracker()
    arrived_ids: set = set()
    queues: Dict[int, Deque[Dict[str, Any]]] = {}

    running: Optional[Dict[str, Any]] = None
    quantum_used = 0
    completed_count = 0
    total_processes = len(processes)
    current_time = 0
    idle_active = False

    while completed_count < total_processes:
        # 1. Enqueue arrivals at current_time into their priority FIFO queue.
        newly = mark_arrivals_at_time(processes, current_time, arrived_ids)
        for p in newly:
            queues.setdefault(p["priority"], deque()).append(p)
            recorder.record(
                time=current_time,
                event_type="ARRIVAL",
                running_process=running["id"] if running else None,
                ready_queue=_flatten_queues(queues),
                processes=processes,
                timeline=timeline,
                explanation=(
                    f"Process {p['id']} arrived at time {current_time} (priority {p['priority']}, burst {p['burstTime']}) "
                    f"and entered the FIFO queue for priority level {p['priority']}."
                ),
                context_switches_so_far=switches.count,
            )

        # 2. Complete running process if finished.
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
                ready_queue=_flatten_queues(queues),
                processes=processes,
                timeline=timeline,
                explanation=f"Process {finished_id} completed execution at time {current_time}.",
                context_switches_so_far=switches.count,
            )
            if completed_count == total_processes:
                break

        # 3. Check strictly higher-priority preemption OR quantum expiration.
        if running is not None:
            top_prio = _highest_active_priority(queues)

            if top_prio is not None and top_prio < running["priority"]:
                preempted = running
                preempted["state"] = "READY"
                queues.setdefault(preempted["priority"], deque()).append(preempted)
                running = None
                quantum_used = 0

                recorder.record(
                    time=current_time,
                    event_type="PREEMPTION",
                    running_process=None,
                    ready_queue=_flatten_queues(queues),
                    processes=processes,
                    timeline=timeline,
                    explanation=(
                        f"A process at strictly higher priority ({top_prio}) is ready while {preempted['id']} "
                        f"(priority {preempted['priority']}) is running. {preempted['id']} is preempted at time "
                        f"{current_time} and returned to the back of priority {preempted['priority']}'s queue "
                        "(it will receive a fresh quantum when rescheduled)."
                    ),
                    context_switches_so_far=switches.count,
                )
            elif quantum_used >= time_quantum:
                same_level_queue = queues.get(running["priority"])
                if same_level_queue:
                    expired = running
                    expired["state"] = "READY"
                    same_level_queue.append(expired)
                    running = None
                    quantum_used = 0

                    recorder.record(
                        time=current_time,
                        event_type="QUANTUM_EXPIRED",
                        running_process=None,
                        ready_queue=_flatten_queues(queues),
                        processes=processes,
                        timeline=timeline,
                        explanation=(
                            f"Time quantum ({time_quantum}) expired for {expired['id']} at time {current_time}. "
                            f"Because another process shares priority {expired['priority']}, {expired['id']} moves "
                            "to the back of that priority level's FIFO queue."
                        ),
                        context_switches_so_far=switches.count,
                    )
                else:
                    # Only ready process at this priority level — keep running with no context switch.
                    quantum_used = 0
                    recorder.record(
                        time=current_time,
                        event_type="QUANTUM_EXPIRED",
                        running_process=running["id"],
                        ready_queue=_flatten_queues(queues),
                        processes=processes,
                        timeline=timeline,
                        explanation=(
                            f"Time quantum ({time_quantum}) expired for {running['id']} at time {current_time}, "
                            f"but it is the only ready process at priority {running['priority']}. "
                            "It continues executing with no context switch."
                        ),
                        context_switches_so_far=switches.count,
                    )

        # 4. Dispatch front of the highest active priority queue if CPU is free.
        if running is None:
            top_prio = _highest_active_priority(queues)
            if top_prio is not None:
                running = queues[top_prio].popleft()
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
                    ready_queue=_flatten_queues(queues),
                    processes=processes,
                    timeline=timeline,
                    explanation=(
                        f"Process {running['id']} (priority {running['priority']}) is dispatched from the front of "
                        f"priority {top_prio}'s queue at time {current_time}{switch_note} with a fresh quantum of {time_quantum}."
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
                        explanation=f"CPU becomes IDLE at time {current_time} because no priority queue has ready processes.",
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
        reason = (
            f"{running['id']} ran in Priority + Round Robin (priority {running['priority']}, quantum {time_quantum})."
        )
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
        algorithm_id="PRIORITY_RR",
        algorithm_name="Priority with Round Robin",
        algorithm_type="Preemptive",
        processes=processes,
        timeline=timeline,
        steps=recorder.steps,
        context_switches=switches.count,
        warnings=warnings,
        extra={
            "timeQuantum": time_quantum,
            "quantumPolicy": "Fresh full quantum on reschedule after preemption",
        },
    )
