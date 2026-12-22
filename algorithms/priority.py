"""Non-preemptive Priority Scheduling.

Rules:
- Select the ready process with the highest priority (smaller integer = higher priority).
- Break priority ties using earlier Arrival Time, then original input order (FCFS).
- Run the selected process until completion.
- Record CPU IDLE periods when no process is ready.
"""

from __future__ import annotations

from typing import Any, Dict, List

from .common import (
    IDLE_ID,
    ContextSwitchTracker,
    StepRecorder,
    append_timeline_segment,
    build_result,
    mark_arrivals_at_time,
    prepare_processes,
    tie_break_arrival,
)


def _priority_key(proc: Dict[str, Any]) -> tuple:
    return (proc["priority"], proc["arrivalTime"], proc["inputOrder"])


def run_priority(raw_processes: List[Dict[str, Any]], **_: Any) -> Dict[str, Any]:
    processes = prepare_processes(raw_processes)
    timeline: List[Dict[str, Any]] = []
    recorder = StepRecorder()
    switches = ContextSwitchTracker()
    arrived_ids: set = set()
    ready_queue: List[Dict[str, Any]] = []

    current_time = 0
    completed_count = 0
    total_processes = len(processes)

    while completed_count < total_processes:
        newly = mark_arrivals_at_time(processes, current_time, arrived_ids)
        for p in newly:
            ready_queue.append(p)
            ready_queue.sort(key=_priority_key)
            recorder.record(
                time=p["arrivalTime"],
                event_type="ARRIVAL",
                running_process=None,
                ready_queue=[q["id"] for q in ready_queue],
                processes=processes,
                timeline=timeline,
                explanation=(
                    f"Process {p['id']} arrived at time {p['arrivalTime']} (priority {p['priority']}, burst {p['burstTime']})."
                ),
                context_switches_so_far=switches.count,
            )

        if not ready_queue:
            next_arrival = min(p["arrivalTime"] for p in processes if p["id"] not in arrived_ids)
            append_timeline_segment(
                timeline,
                IDLE_ID,
                current_time,
                next_arrival,
                f"No process was ready between time {current_time} and {next_arrival}.",
            )
            recorder.record(
                time=current_time,
                event_type="IDLE",
                running_process=None,
                ready_queue=[],
                processes=processes,
                timeline=timeline,
                explanation=f"CPU is IDLE from time {current_time} to {next_arrival} waiting for the next arrival.",
                context_switches_so_far=switches.count,
            )
            current_time = next_arrival
            continue

        ready_queue.sort(key=_priority_key)
        proc = ready_queue.pop(0)

        switched = switches.record_dispatch(proc["id"])
        proc["state"] = "RUNNING"
        proc["firstStartTime"] = current_time

        reason = (
            f"{proc['id']} has the highest priority (value {proc['priority']}; lower number means higher priority)."
        )
        start_time = current_time
        end_time = start_time + proc["burstTime"]
        switch_note = " (context switch)" if switched else ""

        recorder.record(
            time=start_time,
            event_type="DISPATCH",
            running_process=proc["id"],
            ready_queue=[q["id"] for q in ready_queue],
            processes=processes,
            timeline=timeline,
            explanation=f"Process {proc['id']} is dispatched at time {start_time}{switch_note}. {reason}",
            context_switches_so_far=switches.count,
        )

        mid_arrivals = [
            p
            for p in processes
            if p["id"] not in arrived_ids and start_time < p["arrivalTime"] <= end_time
        ]
        mid_arrivals.sort(key=tie_break_arrival)

        last_segment_time = start_time
        for arrival_proc in mid_arrivals:
            seg_end = arrival_proc["arrivalTime"]
            append_timeline_segment(timeline, proc["id"], last_segment_time, seg_end, reason)
            proc["remainingTime"] -= seg_end - last_segment_time
            last_segment_time = seg_end

            arrived_ids.add(arrival_proc["id"])
            arrival_proc["state"] = "READY"
            ready_queue.append(arrival_proc)
            ready_queue.sort(key=_priority_key)
            recorder.record(
                time=arrival_proc["arrivalTime"],
                event_type="ARRIVAL",
                running_process=proc["id"],
                ready_queue=[q["id"] for q in ready_queue],
                processes=processes,
                timeline=timeline,
                explanation=(
                    f"Process {arrival_proc['id']} arrived at time {arrival_proc['arrivalTime']} (priority {arrival_proc['priority']}). "
                    f"Because Priority scheduling is non-preemptive, {proc['id']} continues until completion."
                ),
                context_switches_so_far=switches.count,
            )

        append_timeline_segment(timeline, proc["id"], last_segment_time, end_time, reason)
        proc["remainingTime"] = 0
        proc["completionTime"] = end_time
        proc["state"] = "COMPLETED"
        current_time = end_time
        completed_count += 1

        recorder.record(
            time=end_time,
            event_type="COMPLETION",
            running_process=None,
            ready_queue=[q["id"] for q in ready_queue],
            processes=processes,
            timeline=timeline,
            explanation=f"Process {proc['id']} completed execution at time {end_time}.",
            context_switches_so_far=switches.count,
        )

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
        algorithm_id="PRIORITY",
        algorithm_name="Non-preemptive Priority",
        algorithm_type="Non-preemptive",
        processes=processes,
        timeline=timeline,
        steps=recorder.steps,
        context_switches=switches.count,
    )
