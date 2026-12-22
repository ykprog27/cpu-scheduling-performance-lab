"""First Come First Served (FCFS) — Non-preemptive CPU Scheduling.

Rules:
- Execute processes strictly in arrival order.
- Run each selected process until completion.
- Break simultaneous arrival ties using original input order.
- Record CPU IDLE periods whenever no process has arrived yet.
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


def run_fcfs(raw_processes: List[Dict[str, Any]], **_: Any) -> Dict[str, Any]:
    processes = prepare_processes(raw_processes)
    ordered = sorted(processes, key=tie_break_arrival)

    timeline: List[Dict[str, Any]] = []
    recorder = StepRecorder()
    switches = ContextSwitchTracker()
    arrived_ids: set = set()
    ready_queue: List[Dict[str, Any]] = []

    current_time = 0

    for proc in ordered:
        # Handle arrivals that occur up to the current time before checking for IDLE.
        newly = mark_arrivals_at_time(processes, current_time, arrived_ids)
        for p in newly:
            ready_queue.append(p)
            recorder.record(
                time=p["arrivalTime"],
                event_type="ARRIVAL",
                running_process=None,
                ready_queue=[q["id"] for q in ready_queue],
                processes=processes,
                timeline=timeline,
                explanation=f"Process {p['id']} arrived at time {p['arrivalTime']} (burst {p['burstTime']}) and entered the Ready Queue.",
                context_switches_so_far=switches.count,
            )

        # If the next process has not arrived yet, record an explicit IDLE period.
        if current_time < proc["arrivalTime"]:
            idle_start = current_time
            idle_end = proc["arrivalTime"]
            append_timeline_segment(
                timeline,
                IDLE_ID,
                idle_start,
                idle_end,
                f"No process was ready between time {idle_start} and {idle_end}.",
            )
            recorder.record(
                time=idle_start,
                event_type="IDLE",
                running_process=None,
                ready_queue=[],
                processes=processes,
                timeline=timeline,
                explanation=f"CPU is IDLE from time {idle_start} to {idle_end} waiting for {proc['id']} to arrive.",
                context_switches_so_far=switches.count,
            )
            current_time = idle_end

            newly = mark_arrivals_at_time(processes, current_time, arrived_ids)
            for p in newly:
                ready_queue.append(p)
                recorder.record(
                    time=p["arrivalTime"],
                    event_type="ARRIVAL",
                    running_process=None,
                    ready_queue=[q["id"] for q in ready_queue],
                    processes=processes,
                    timeline=timeline,
                    explanation=f"Process {p['id']} arrived at time {p['arrivalTime']} (burst {p['burstTime']}) and entered the Ready Queue.",
                    context_switches_so_far=switches.count,
                )

        # Dispatch the head of the FCFS queue.
        if proc in ready_queue:
            ready_queue.remove(proc)

        switched = switches.record_dispatch(proc["id"])
        proc["state"] = "RUNNING"
        proc["firstStartTime"] = current_time

        reason = (
            f"{proc['id']} arrived earliest in FCFS order (arrival {proc['arrivalTime']}, input order {proc['inputOrder'] + 1})."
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

        # Record any processes that arrive while this process executes non-preemptively.
        mid_arrivals = [
            p
            for p in ordered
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
            recorder.record(
                time=arrival_proc["arrivalTime"],
                event_type="ARRIVAL",
                running_process=proc["id"],
                ready_queue=[q["id"] for q in ready_queue],
                processes=processes,
                timeline=timeline,
                explanation=(
                    f"Process {arrival_proc['id']} arrived at time {arrival_proc['arrivalTime']} while {proc['id']} was running. "
                    f"Because FCFS is non-preemptive, {arrival_proc['id']} waits in the Ready Queue."
                ),
                context_switches_so_far=switches.count,
            )

        append_timeline_segment(timeline, proc["id"], last_segment_time, end_time, reason)
        proc["remainingTime"] = 0
        proc["completionTime"] = end_time
        proc["state"] = "COMPLETED"
        current_time = end_time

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
        explanation=f"All {len(processes)} processes completed by time {current_time}.",
        context_switches_so_far=switches.count,
    )

    return build_result(
        algorithm_id="FCFS",
        algorithm_name="First Come First Served",
        algorithm_type="Non-preemptive",
        processes=processes,
        timeline=timeline,
        steps=recorder.steps,
        context_switches=switches.count,
    )
