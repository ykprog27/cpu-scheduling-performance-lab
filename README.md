# CPU Scheduling Simulator — Performance Lab

An interactive Operating Systems educational project built with **Python + Flask** and **Three.js / Chart.js / Vanilla JavaScript**. Every scheduling calculation executes on the Python backend as the single source of truth, and the frontend visualizes live step traces, Gantt charts, and a connected 3D topographic performance landscape.

---

## 1. What the Project Does

- Simulates **seven CPU scheduling algorithms** interactively with step-by-step local playback (`0.25x` to `4x`), animated progressive Gantt charts, live CPU & Ready Queue views, and event explanations.
- Compares all seven algorithms side-by-side on the exact same process workload and shared Time Quantum.
- Visualizes comparison results as a **connected 3D mountain landscape** where higher peaks always represent better performance for the selected metric.
- Provides an interactive **3D Algorithm Explorer constellation** explaining rules, trade-offs, tie-breaking, and starvation behavior.
- Includes dedicated interactive demonstrations for the **FCFS Convoy Effect** (Case A = `17.00`, Case B = `3.00`), **Starvation & Aging**, and a **built-in verification test suite**.

---

## 2. The Seven Implemented Algorithms

| ID | Algorithm | Type | File |
|---|---|---|---|
| `FCFS` | First Come First Served | Non-preemptive | `algorithms/fcfs.py` |
| `SJF` | Shortest Job First | Non-preemptive | `algorithms/sjf.py` |
| `SRTF` | Shortest Remaining Time First | Preemptive | `algorithms/srtf.py` |
| `RR` | Round Robin | Preemptive | `algorithms/round_robin.py` |
| `PRIORITY` | Non-preemptive Priority | Non-preemptive | `algorithms/priority.py` |
| `PRIORITY_PREEMPTIVE` | Preemptive Priority (with optional Aging) | Preemptive | `algorithms/priority_preemptive.py` |
| `PRIORITY_RR` | Priority with Round Robin | Preemptive | `algorithms/priority_rr.py` |

Shared helpers for input copying, timeline merging, context-switch tracking, step snapshots, and metric calculation live in `algorithms/common.py`.

---

## 3. Technology Stack

- **Backend**: Python 3.10+, Flask, Python standard library
- **Frontend**: HTML5, CSS3, Vanilla JavaScript (ES6)
- **Visualizations**: Three.js (r128 + OrbitControls), Chart.js (4.4.1), GSAP (3.12.5)
- No React, TypeScript, database, Docker, or frontend build step required.

---

## 4. Folder Structure

```text
CPU-Scheduling-Performance-Lab/
│
├── app.py
├── requirements.txt
├── README.md
│
├── algorithms/
│   ├── __init__.py
│   ├── common.py
│   ├── fcfs.py
│   ├── sjf.py
│   ├── srtf.py
│   ├── round_robin.py
│   ├── priority.py
│   ├── priority_preemptive.py
│   └── priority_rr.py
│
├── templates/
│   └── index.html
│
└── static/
    ├── css/
    │   └── style.css
    ├── js/
    │   ├── main.js
    │   ├── api.js
    │   ├── simulation.js
    │   ├── performance-landscape.js
    │   ├── algorithm-explorer.js
    │   └── charts.js
    └── assets/
```

---

## 5. How the Frontend Communicates with Python

All scheduling logic lives exclusively in Python. The frontend calls the Flask JSON API via `fetch()` (wrapped in `static/js/api.js`):

- `GET /api/health` — backend status check
- `GET /api/algorithms` — metadata and educational descriptions for all 7 algorithms
- `POST /api/run` — validates input, runs one Python algorithm, returns full timeline, ordered steps, process results, criteria, and warnings
- `POST /api/compare` — executes all 7 algorithms on identical input and returns combined metrics
- `GET /api/test-cases` — built-in lecture benchmarks, edge cases, and validation tests
- `POST /api/test-cases/run` — executes one or all built-in tests and returns `PASS` / `FAIL` / `DEMO`

Each `/api/run` call returns the complete trace once; playback steps navigate locally in JavaScript with zero extra HTTP requests.

---

## 6. How the 3D Performance Landscape Works

`static/js/performance-landscape.js` renders **one continuous connected Three.js `PlaneGeometry` mesh** shaded with a custom GLSL topographic contour shader:

- Seven distinct peaks are positioned across the terrain so every algorithm has a recognizable region and clear line of sight from the default camera.
- Raw backend values are normalized to `[0, 1]` according to whether lower or higher is better:
  - **Lower is better**: Average Waiting Time, Average Turnaround Time, Average Response Time, Context Switches
  - **Higher is better**: CPU Utilization, Throughput
- Equal metric values are safely handled without division by zero.
- **A higher mountain always represents better performance** for the active metric. Both the normalized score (`0–100`) and the actual numerical measurement are displayed in tooltips, labels, and the details panel.
- Color progression moves from muted indigo-violet (lower) → teal (medium) → cyan (high) → warm amber highlight (summit).
- Before any comparison is run, the terrain rests completely flat with zero fabricated heights.
- If WebGL is unavailable, an interactive Chart.js 2D fallback chart renders automatically.

---

## 7. How Algorithm Explorer Works

`static/js/algorithm-explorer.js` creates an interactive 3D constellation space with seven glowing planetary nodes connected by conceptual lines (e.g., `FCFS ↔ SJF ↔ SRTF`, `PRIORITY ↔ PRIORITY_PREEMPTIVE ↔ PRIORITY_RR`, `RR ↔ PRIORITY_RR`). Hovering highlights a node and its related edges; clicking eases the camera to focus on it and opens a detailed educational inspector with a **Try This Algorithm in Studio** button. An SVG constellation fallback is provided if WebGL is unavailable.

---

## 8. Scheduling Formulas

```text
Turnaround Time (TAT) = Completion Time (CT) - Arrival Time (AT)
Waiting Time (WT)     = Turnaround Time (TAT) - Burst Time (BT)
Response Time (RT)    = First Start Time - Arrival Time (AT)

CPU Utilization       = (Total Busy Time / Total Elapsed Time) × 100
Throughput            = Completed Processes / Total Elapsed Time
Average TAT           = Sum(TAT) / Number of Processes
Average WT            = Sum(WT) / Number of Processes
Average RT            = Sum(RT) / Number of Processes
```

Internal calculations retain full floating-point precision; displayed values are rounded to two decimal places (three for throughput).

---

## 9. Tie-Breaking & Preemption Conventions

- Smaller priority integer means **higher priority**.
- Ties break by earlier **Arrival Time**, then original **input order**.
- Original input data is never mutated.
- CPU `IDLE` periods always appear explicitly in the timeline.
- Adjacent timeline segments belonging to the same process are merged cleanly.
- **SRTF** never preempts on equal remaining time.
- **Preemptive Priority** never preempts on equal priority.
- **Round Robin**: when a new process arrives at the exact timestamp a quantum expires, the newly arrived process is enqueued **first**, then the expired process is re-enqueued at the back.
- **Preemptive Priority Aging**: tracks continuous ready-queue wait time; after `agingInterval` ticks, improves `effectivePriority` by `agingStep` (down to `minPriority`) without modifying the original `priority`, resets that process's wait counter to `0`, and records an `AGING_BOOST` event.
- **Priority with Round Robin**: an interrupted process starts with a **fresh full time quantum** when later rescheduled. If a process is the only ready process at its priority level when its quantum expires, it continues with zero context switches.

---

## 10. Context Switch Convention

- The initial dispatch is **not** counted as a context switch.
- A switch **is** counted whenever execution transitions from one real process to a different real process (even if an `IDLE` period occurred in between).
- Entering or leaving `IDLE` is **not** counted as a process switch.
- A process continuing execution without another real process running in between counts as zero context switches.

---

## 11. How to Run

```bash
cd CPU-Scheduling-Performance-Lab
pip install -r requirements.txt
python app.py
```

Open `http://127.0.0.1:5000` in your browser.

---

## 12. Deployment (Vercel & Render)

The project includes ready-to-use deployment files:

- **Vercel**: `vercel.json` routes all traffic directly to `app.py` via `@vercel/python`, preserving original request paths (`/`, `/api/*`, `/static/*`).
  1. Push this folder to a GitHub repository.
  2. Go to Vercel → **Add New → Project** → import the repository.
  3. Keep defaults and click **Deploy**.
- **Render**: `Procfile` (`web: gunicorn app:app`) + `gunicorn` in `requirements.txt`.
  1. Push this folder to GitHub.
  2. Create a new **Web Service** on Render pointing to the repo.
  3. Build command: `pip install -r requirements.txt`
  4. Start command: `gunicorn app:app`
