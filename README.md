# Ontology Studio: Attendance ontology demo

A learning project that stores a small **ontology** (entities, properties, relations and rules) in **PostgreSQL**, keeps a **graph** copy in **Apache AGE**, and shows it as an interactive graph with **Cytoscape.js** in an **ASP.NET Core MVC** app.

## What it shows
- **Entities:** Student, Teacher, Class, AttendanceRecord
- **Properties:** roll_no, name, date, status …
- **Relations:** Student ATTENDS Class, Teacher TEACHES Class, AttendanceRecord BELONGS_TO Student, AttendanceRecord FOR_CLASS Class
- **Rules:** R-A1 attendance ≥ 75%, R-A2 an absence needs a reason

## Technology
| Part | Technology |
|---|---|
| Database | PostgreSQL 18 in Docker (image `apache/age`) |
| Graph | Apache AGE + Cypher |
| Backend | ASP.NET Core MVC (.NET 10), Npgsql, Dapper |
| Frontend | Razor, CSS, JavaScript, Cytoscape.js |
| SQL editor | DBeaver Community |

---

## 1. Install the tools (one time, Windows PowerShell)

| Tool | Install | Check |
|---|---|---|
| WSL 2 (needed by Docker) | `wsl --install` *(PowerShell as Administrator, then restart the PC)* | `wsl --status` |
| Docker Desktop | `winget install --id Docker.DockerDesktop -e` | `docker --version` |
| Git | `winget install --id Git.Git -e` | `git --version` |
| .NET 10 SDK | `winget install --id Microsoft.DotNet.SDK.10 -e` | `dotnet --version` |
| DBeaver Community | `winget search dbeaver` then `winget install --id DBeaver.DBeaver.Community -e` | open DBeaver from the Start menu |

> After installing, **close and reopen PowerShell** so the new commands are found.
> Open **Docker Desktop** once and wait until it says **Engine running**.

Check that Docker works:
```powershell
docker run hello-world
```
You should see **Hello from Docker!**

---

## 2. Start PostgreSQL + Apache AGE

**First time only:** create the container.
```powershell
docker run --name age-db -p 5455:5432 -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=attendance -d apache/age
```

**Check it is running** (STATUS must be **Up**):
```powershell
docker ps
```

**Every day after that:**
```powershell
docker start age-db      # start the database
docker stop age-db       # stop it when you finish
docker ps -a             # list all containers, running or stopped
docker logs age-db       # see the database log if something is wrong
```

**Open a SQL prompt inside the container** (optional, instead of DBeaver):
```powershell
docker exec -it age-db psql -U postgres -d attendance
```
The prompt changes to `attendance=#`. Type SQL there; type `\q` to go back to PowerShell.

> Remember: `PS C:\…>` runs **Windows commands**, `attendance=#` runs **SQL**.

Check that Apache AGE works (at the `attendance=#` prompt):
```sql
CREATE EXTENSION IF NOT EXISTS age;
LOAD 'age';
SET search_path = public, ag_catalog, "$user";
SELECT * FROM ag_catalog.ag_graph;
```

---

## 3. Create the tables and the graph

1. Open **DBeaver** → **New Database Connection** → **PostgreSQL** → Next.
2. Host `localhost` · Port `5455` · Database `attendance` · Username `postgres` · Password `postgres` → **Test Connection** → Finish.
3. Right-click the connection → **SQL Editor → New SQL script**.
4. Open `database/setup.sql` from this repository, paste it and run it with **Alt + X**.
5. The last result shows **4 rows**: Student ATTENDS Class, and so on.

Every SQL script that uses the graph must start with:
```sql
LOAD 'age';
SET search_path = public, ag_catalog, "$user";
```
Put **public first**, so your own tables are created in `public`, not in AGE's `ag_catalog`.

---

## 4. Run the app

```powershell
cd <folder where you cloned this repository>
dotnet restore           # downloads Npgsql and Dapper
dotnet build             # must say "Build succeeded"
dotnet run               # prints "Now listening on: http://localhost:5xxx"
```
Open that address in the browser. Press **Ctrl + C** to stop the app.

The connection string is in `appsettings.json`:
```
Host=localhost;Port=5455;Database=attendance;Username=postgres;Password=postgres
```

**How this project was created (for reference):**
```powershell
dotnet new mvc -n OntologyViewer
cd OntologyViewer
dotnet add package Npgsql
dotnet add package Dapper
```

---

## 5. Troubleshooting

| Problem | Fix |
|---|---|
| `docker` / `git` "is not recognized" | Close and reopen PowerShell after installing. |
| `docker ps` shows nothing | `docker start age-db` (and make sure Docker Desktop is open). |
| Port 5455 already in use | Use another port, e.g. `-p 5456:5432`, and change the connection string to match. |
| DBeaver: *invalid value for parameter "TimeZone": "Asia/Calcutta"* | Open `%LOCALAPPDATA%\DBeaver\dbeaver.ini`, add a new last line `-Duser.timezone=Asia/Kolkata`, save, restart DBeaver. |
| DBeaver shows no connections panel | Window → Show View → Other… → **Database Navigator**. |
| SQL typed in PowerShell gives red errors | Run it at the `attendance=#` prompt or in DBeaver, not in PowerShell. |
| Tables created in `ag_catalog` | `ALTER TABLE ag_catalog.<table> SET SCHEMA public;` and use `SET search_path = public, ag_catalog, "$user";` |
| Build error: *file is locked by OntologyViewer (1234)* | The app is still running: press **Ctrl + C**, or `taskkill /PID 1234 /F`. |
| *Unable to resolve service for type IOntologyRepository* | `Program.cs` must contain `builder.Services.AddSingleton<OntologyViewer.Data.IOntologyRepository, OntologyViewer.Data.OntologyRepository>();` |
| App shows "Cannot reach the database" | `docker ps` → is `age-db` **Up**? Is the port in `appsettings.json` **5455**? Did you run `database/setup.sql`? |

---

## How it works
```
Browser → HomeController → OntologyRepository → PostgreSQL tables + Apache AGE graph
        ← JSON (api/ontology, api/graph) ← site.js draws the graph with Cytoscape.js
```
- **Tables** are the master copy. The **AGE graph** is a copy of entities (nodes) and relations (edges) for connection queries, written in **Cypher** (the same language Neo4j uses).
- AGE stores the graph as normal PostgreSQL tables in a schema named after the graph, so one database holds both.

## Project files
| File | Purpose |
|---|---|
| `appsettings.json` | Connection string |
| `Models/OntologyModels.cs` | C# records for rows, nodes and edges |
| `Data/OntologyRepository.cs` | Reads tables (SQL, Dapper) and graph (Cypher) |
| `Program.cs` | Registers the repository |
| `Controllers/HomeController.cs` | Page + `api/ontology` + `api/graph` |
| `Views/Shared/_Layout.cshtml` | Page frame, fonts, Cytoscape script |
| `Views/Home/Index.cshtml` | Screen layout |
| `wwwroot/css/site.css` | Design |
| `wwwroot/js/site.js` | Graph, clicks, search, layouts, tour |
| `wwwroot/lib/cytoscape/` | Cytoscape.js library |
| `database/setup.sql` | Creates the whole database |

> The password `postgres` is for local learning only. Never use it in a real deployment.