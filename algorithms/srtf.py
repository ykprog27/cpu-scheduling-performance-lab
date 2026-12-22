"""Shortest Remaining Time First (SRTF) — Preemptive SJF.

Rules:
- Always select the ready process with the smallest Remaining Time.
- Reconsider the running process whenever a new process arrives.
- Preempt ONLY when another process has a STRICTLY smaller Remaining Time.
- Do NOT preempt on equal Remaining Time.
- Break ties using earlier Arrival Time, then original input order.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from .common import (
    IDLE_ID,
    ContextSwitchTracker,
    StepRecorder,
    append_timeline_segment,
    build_result,
    mark_arrivals_at_time,
    prepare_processes,
)


def _srtf_key(proc: Dict[str, Any]) -> tuple:
    return (proc["remainingTime"], proc["arrivalTime"], proc["inputOrder"])


def run_srtf(raw_processes: List[Dict[str, Any]], **_: Any) -> Dict[str, Any]:
    processes = prepare_processes(raw_processes)
    timeline: List[Dict[str, Any]] = []
    recorder = StepRecorder()
    switches = ContextSwitchTracker()
    arrived_ids: set = set()
    ready_list: List[Dict[str, Any]] = []

    running: Optional[Dict[str, Any]] = None
    completed_count = 0
    total_processes = len(processes)
    current_time = 0
    idle_active = False

    while completed_count < total_processes:
        # 1. Process all arrivals at the current timestamp.
        newly = mark_arrivals_at_time(processes, current_time, arrived_ids)
        for p in newly:
            ready_list.append(p)
            ready_list.sort(key=_srtf_key)
            extra = (
                f" Running process {running['id']} has remaining time {running['remainingTime']}."
                if running is not None
                else ""
            )
            recorder.record(
                time=current_time,
                event_type="ARRIVAL",
                running_process=running["id"] if running else None,
                ready_queue=[q["id"] for q in ready_list],
                processes=processes,
                timeline=timeline,
                explanation=(
                    f"Process {p['id']} arrived at time {current_time} with remaining time {p['remainingTime']}.{extra}"
                ),
                context_switches_so_far=switches.count,
            )

        # 2. Complete the running process if its remaining time reached zero.
        if running is not None and running["remainingTime"] == 0:
            running["completionTime"] = current_time
            running["state"] = "COMPLETED"
            finished_id = running["id"]
            running = None
            completed_count += 1
            ready_list.sort(key=_srtf_key)

            recorder.record(
                time=current_time,
                event_type="COMPLETION",
                running_process=None,
                ready_queue=[q["id"] for q in ready_list],
                processes=processes,
                timeline=timeline,
                explanation=f"Process {finished_id} completed execution at time {current_time}.",
                context_switches_so_far=switches.count,
            )
            if completed_count == total_processes:
                break

        # 3. Check for preemption only on STRICTLY smaller remaining time.
        if running is not None and ready_list:
            ready_list.sort(key=_srtf_key)
            best = ready_list[0]
            if best["remainingTime"] < running["remainingTime"]:
                preempted = running
                preempted["state"] = "READY"
                ready_list.append(preempted)
                ready_list.sort(key=_srtf_key)

                # Remove the newly selected best process from the ready queue and run it.
                ready_list.remove(best)
                running = best
                running["state"] = "RUNNING"
                if running["firstStartTime"] is None:
                    running["firstStartTime"] = current_time
                switches.record_dispatch(running["id"])
                idle_active = False

                recorder.record(
                    time=current_time,
                    event_type="PREEMPTION",
                    running_process=running["id"],
                    ready_queue=[q["id"] for q in ready_list],
                    processes=processes,
                    timeline=timeline,
                    explanation=(
                        f"Process {best['id']} has a shorter remaining time ({best['remainingTime']}) than "
                        f"{preempted['id']} ({preempted['remainingTime']}). Therefore, {preempted['id']} is preempted "
                        f"at time {current_time} and {best['id']} is dispatched (context switch)."
                    ),
                    context_switches_so_far=switches.count,
                )

        # 4. If CPU is free, dispatch the shortest ready process or record IDLE.
        if running is None:
            if ready_list:
                ready_list.sort(key=_srtf_key)
                running = ready_list.pop(0)
                running["state"] = "RUNNING"
                if running["firstStartTime"] is None:
                    running["firstStartTime"] = current_time
                switched = switches.record_dispatch(running["id"])
                idle_active = False
                switch_note = " (context switch)" if switched else ""

                recorder.record(
                    time=current_time,
                    event_type="DISPATCH",
                    running_process=running["id"],
                    ready_queue=[q["id"] for q in ready_list],
                    processes=processes,
                    timeline=timeline,
                    explanation=(
                        f"Process {running['id']} is dispatched at time {current_time}{switch_note} with the smallest "
                        f"remaining time ({running['remainingTime']})."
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
                        explanation=f"CPU becomes IDLE at time {current_time} because no process is ready.",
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

        # 5. Execute the running process for 1 time unit.
        reason = (
            f"{running['id']} had the shortest remaining time ({running['remainingTime']}) at time {current_time}."
        )
        append_timeline_segment(timeline, running["id"], current_time, current_time + 1, reason)
        running["remainingTime"] -= 1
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
        algorithm_id="SRTF",
        algorithm_name="Shortest Remaining Time First",
        algorithm_type="Preemptive",
        processes=processes,
        timeline=timeline,
        steps=recorder.steps,
        context_switches=switches.count,
    )
