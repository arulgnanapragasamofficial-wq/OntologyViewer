// ===== Ontology Studio =====
// 1. Loads the tables (api/ontology) and the graph (api/graph).
// 2. Draws the graph with Cytoscape.js.
// 3. Shows details, Cypher and storage for whatever you click.
(() => {
    const $ = id => document.getElementById(id);
    const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const COLORS = ["#ff7a59", "#4fb3e8", "#a78bfa", "#34d399", "#f5b942", "#f472b6"];

    let O = null;            // tables data
    let G = null;            // graph data
    let cy = null;           // Cytoscape instance
    let sideTab = "entities";
    let paneTab = "details";
    let selected = null;     // { kind, id }
    let layoutName = "cose";
    let touring = null;

    // ---------- helpers ----------
    const entityById = id => O.Entities.find(e => e.Id === id);
    const nodeIdOfEntity = entityId => (G.Nodes.find(n => n.EntityId === entityId) || {}).Id;
    const colorOf = entityId => COLORS[(O.Entities.findIndex(e => e.Id === entityId)) % COLORS.length];

    // The API returns camelCase JSON; convert it to PascalCase once so the code reads like the C# models.
    const pascal = v => Array.isArray(v) ? v.map(pascal)
        : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k.charAt(0).toUpperCase() + k.slice(1), (k === "sql" || k === "cypher") ? x : pascal(x)]))
        : v;

    function setStatus(text, cls) { const s = $("status"); s.textContent = text; s.className = "status " + (cls || ""); }

    // ---------- load ----------
    async function load() {
        try {
            const [r1, r2] = await Promise.all([fetch("/api/ontology"), fetch("/api/graph")]);
            const [j1, j2] = await Promise.all([r1.json(), r2.json()]);
            if (!r1.ok) throw new Error(j1.error || "Could not load the tables");
            if (!r2.ok) throw new Error(j2.error || "Could not load the graph");
            O = pascal(j1); G = pascal(j2);
            renderHeader();
            renderList();
            buildGraph();
            renderPane();
            setStatus(`Tables from PostgreSQL · graph "${G.GraphName}" from Apache AGE (${G.Nodes.length} nodes, ${G.Edges.length} edges)`, "ok");
        } catch (err) {
            setStatus(err.message, "err");
            $("ontoName").textContent = "Not connected";
            $("pane").innerHTML = `<h2>Cannot reach the database</h2><p>${esc(err.message)}</p>
                <div class="hint"><div><b>1</b><span>Is Docker Desktop running and is the <code>age-db</code> container <b>Up</b>? Check with <code>docker ps</code>.</span></div>
                <div><b>2</b><span>Does the connection string in <code>appsettings.json</code> use port <b>5455</b>?</span></div>
                <div><b>3</b><span>Did you create the tables and the <code>attendance_graph</code> graph in DBeaver?</span></div></div>`;
        }
    }

    // ---------- header ----------
    function renderHeader() {
        $("ontoName").textContent = O.Ontology.Name + " ontology";
        $("ontoDesc").textContent = O.Ontology.Description || "";
        const stats = [["Entities", O.Entities.length], ["Properties", O.Properties.length], ["Relations", O.Relations.length], ["Rules", O.Rules.length]];
        $("stats").innerHTML = stats.map(([l, n]) => `<div class="stat"><b data-n="${n}">0</b><span>${l}</span></div>`).join("");
        document.querySelectorAll(".stat b").forEach(b => {
            const target = +b.dataset.n;
            if (reduceMotion) { b.textContent = target; return; }
            const t0 = performance.now();
            const step = now => { const k = Math.min(1, (now - t0) / 900); b.textContent = Math.round(target * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
            requestAnimationFrame(step);
        });
    }

    // ---------- left list ----------
    function renderList() {
        const q = $("search").value.trim().toLowerCase();
        const has = s => !q || String(s).toLowerCase().includes(q);
        let html = "";
        if (sideTab === "entities") {
            html = O.Entities.filter(e => has(e.Name) || has(e.Description) || O.Properties.some(p => p.EntityId === e.Id && has(p.Name))).map(e => {
                const props = O.Properties.filter(p => p.EntityId === e.Id);
                const on = selected && selected.kind === "entity" && selected.id === e.Id ? " on" : "";
                return `<button type="button" class="card${on}" data-kind="entity" data-id="${e.Id}">
                    <h4><span class="dot" style="background:${colorOf(e.Id)}"></span>${esc(e.Name)}</h4>
                    <p>${esc(e.Description)}</p>
                    <div class="chips">${props.map(p => `<span class="chip${p.IsRequired ? " req" : ""}">${esc(p.Name)}</span>`).join("")}</div></button>`;
            }).join("");
        } else if (sideTab === "relations") {
            html = O.Relations.filter(r => has(r.Name) || has(r.FromName) || has(r.ToName)).map(r => {
                const on = selected && selected.kind === "relation" && selected.id === r.Id ? " on" : "";
                return `<button type="button" class="card${on}" data-kind="relation" data-id="${r.Id}">
                    <h4>${esc(r.FromName)}<span class="arrow">→</span>${esc(r.ToName)}</h4>
                    <p><b style="color:var(--accent)">${esc(r.Name)}</b> · ${esc(r.Cardinality || "")}</p></button>`;
            }).join("");
        } else {
            html = O.Rules.filter(r => has(r.Code) || has(r.Description) || has(r.EntityName)).map(r => {
                const on = selected && selected.kind === "rule" && selected.id === r.Id ? " on" : "";
                return `<button type="button" class="card${on}" data-kind="rule" data-id="${r.Id}">
                    <h4>${esc(r.Code)} <span class="sev ${esc(r.Severity)}">${esc(r.Severity)}</span></h4>
                    <p>${esc(r.Description)}</p><div class="chips"><span class="chip">${esc(r.EntityName)}</span></div></button>`;
            }).join("");
        }
        $("list").innerHTML = html || `<p style="color:var(--mut);padding:8px">Nothing matches “${esc(q)}”.</p>`;
        highlightSearch(q);
    }

    // ---------- graph ----------
    function elements() {
        const els = [];
        G.Nodes.forEach(n => els.push({ data: { id: n.Id, label: n.Name, kind: "entity", entityId: n.EntityId, color: colorOf(n.EntityId), w: n.Name.length * 9 + 44 } }));
        G.Edges.forEach(e => els.push({ data: { id: "e" + e.Id, source: e.Source, target: e.Target, label: e.Label, kind: "relation", relationId: e.RelationId } }));
        if ($("tProps").checked) O.Properties.forEach(p => {
            const nid = nodeIdOfEntity(p.EntityId); if (!nid) return;
            els.push({ data: { id: "p" + p.Id, label: p.Name, kind: "property", propertyId: p.Id, required: p.IsRequired ? 1 : 0 } });
            els.push({ data: { id: "pe" + p.Id, source: nid, target: "p" + p.Id, kind: "has" } });
        });
        if ($("tRules").checked) O.Rules.forEach(r => {
            const nid = nodeIdOfEntity(r.EntityId); if (!nid) return;
            els.push({ data: { id: "r" + r.Id, label: r.Code, kind: "rule", ruleId: r.Id } });
            els.push({ data: { id: "re" + r.Id, source: "r" + r.Id, target: nid, kind: "checks" } });
        });
        return els;
    }

    const STYLE = [
        { selector: "node[kind='entity']", style: {
            shape: "round-rectangle", width: "data(w)", height: 48, "background-color": "data(color)",
            label: "data(label)", color: "#0b1016", "font-family": "Space Grotesk, Inter, sans-serif", "font-size": 16, "font-weight": 700,
            "text-valign": "center", "text-halign": "center", "border-width": 0,
            "underlay-color": "data(color)", "underlay-padding": 6, "underlay-opacity": 0.14, "underlay-shape": "round-rectangle" } },
        { selector: "node[kind='property']", style: {
            shape: "ellipse", width: 14, height: 14, "background-color": "#c9d4de", label: "data(label)",
            color: "#c9d4de", "font-size": 11, "font-family": "JetBrains Mono, monospace", "text-valign": "bottom", "text-margin-y": 5 } },
        { selector: "node[kind='property'][required = 1]", style: { "border-width": 3, "border-color": "#f5b942" } },
        { selector: "node[kind='rule']", style: {
            shape: "diamond", width: 34, height: 34, "background-color": "#f5b942", label: "data(label)",
            color: "#f5b942", "font-size": 12, "font-weight": 700, "text-valign": "bottom", "text-margin-y": 6 } },
        { selector: "edge[kind='relation']", style: {
            width: 3, "line-color": "#5d7287", "target-arrow-color": "#5d7287", "target-arrow-shape": "triangle", "arrow-scale": 1.3,
            "curve-style": "bezier", "line-style": "dashed", "line-dash-pattern": [9, 6],
            label: "data(label)", "font-size": 11, "font-weight": 700, color: "#e7edf3", "font-family": "Inter, sans-serif",
            "text-background-color": "#121a22", "text-background-opacity": 1, "text-background-padding": 5,
            "text-background-shape": "roundrectangle", "text-rotation": "autorotate" } },
        { selector: "edge[kind='has']", style: { width: 1.5, "line-color": "#34475b", "curve-style": "straight" } },
        { selector: "edge[kind='checks']", style: { width: 2, "line-color": "#f5b942", "line-style": "dotted", "curve-style": "straight", opacity: 0.8 } },
        { selector: ".faded", style: { opacity: 0.1 } },
        { selector: "node.hl[kind='entity']", style: { "underlay-opacity": 0.35, "underlay-padding": 10 } },
        { selector: "edge.hl[kind='relation']", style: { "line-color": "#ff7a59", "target-arrow-color": "#ff7a59", width: 4 } },
        { selector: "node.sel", style: { "border-width": 4, "border-color": "#ffffff" } },
        { selector: "node.match", style: { "border-width": 4, "border-color": "#4fb3e8" } }
    ];

    function buildGraph() {
        cy = cytoscape({ container: $("cy"), elements: elements(), style: STYLE, wheelSensitivity: 0.25, minZoom: 0.3, maxZoom: 2.5 });
        runLayout();
        cy.on("tap", "node, edge", ev => {
            const d = ev.target.data();
            if (d.kind === "entity") select("entity", d.entityId);
            else if (d.kind === "relation") select("relation", d.relationId);
            else if (d.kind === "property") select("property", d.propertyId);
            else if (d.kind === "rule") select("rule", d.ruleId);
        });
        cy.on("tap", ev => { if (ev.target === cy) select(null); });
        cy.on("mouseover", "node, edge", () => { $("cy").style.cursor = "pointer"; });
        cy.on("mouseout", "node, edge", () => { $("cy").style.cursor = ""; });
        flowEdges();
    }

    function runLayout() {
        const opts = {
            cose: { name: "cose", animate: !reduceMotion, animationDuration: 900, nodeDimensionsIncludeLabels: true, nodeRepulsion: () => 900000, nodeOverlap: 40, idealEdgeLength: () => 190, gravity: 0.2, numIter: 2500, padding: 70 },
            breadthfirst: { name: "breadthfirst", directed: true, spacingFactor: 1.4, animate: !reduceMotion, padding: 60 },
            circle: { name: "circle", animate: !reduceMotion, padding: 60 },
            concentric: { name: "concentric", animate: !reduceMotion, padding: 60, concentric: n => n.data("kind") === "entity" ? 3 : 1, levelWidth: () => 1 }
        }[layoutName];
        const layout = cy.layout(opts);
        layout.one("layoutstop", () => applySelection());
        layout.run();
    }

    // Moving dashes on relation edges: data "flowing" through the graph.
    function flowEdges() {
        if (reduceMotion) return;
        let offset = 0;
        const tick = () => { offset = (offset - 0.6) % 30; cy.edges("[kind='relation']").style("line-dash-offset", offset); requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
    }

    function rebuild() { cy.elements().remove(); cy.add(elements()); runLayout(); }

    function graphElementFor(sel) {
        if (!sel) return null;
        if (sel.kind === "entity") return cy.getElementById(nodeIdOfEntity(sel.id));
        if (sel.kind === "relation") return cy.edges(`[relationId = ${sel.id}]`);
        if (sel.kind === "property") return cy.getElementById("p" + sel.id);
        if (sel.kind === "rule") return cy.getElementById("r" + sel.id);
        return null;
    }

    function applySelection() {
        cy.elements().removeClass("faded hl sel");
        const el = graphElementFor(selected);
        if (!el || el.empty()) { cy.animate({ fit: { eles: cy.elements(), padding: 70 }, duration: reduceMotion ? 0 : 500 }); return; }
        const hood = el.isNode() ? el.closedNeighborhood() : el.union(el.connectedNodes());
        cy.elements().not(hood).addClass("faded");
        hood.addClass("hl");
        if (el.isNode()) el.addClass("sel");
        cy.animate({ fit: { eles: hood, padding: 110 }, duration: reduceMotion ? 0 : 600, easing: "ease-in-out-cubic" });
    }

    function highlightSearch(q) {
        if (!cy) return;
        cy.nodes().removeClass("match");
        if (!q) return;
        cy.nodes().filter(n => String(n.data("label")).toLowerCase().includes(q)).addClass("match");
    }

    function select(kind, id) {
        selected = kind ? { kind, id } : null;
        if (kind === "relation" && sideTab !== "relations") { /* keep tab */ }
        applySelection();
        renderList();
        renderPane();
    }

    // ---------- right pane ----------
    const kw = s => esc(s)
        .replace(/\b(SELECT|FROM|JOIN|WHERE|ORDER BY|AS|ON|LIMIT|MATCH|RETURN|CREATE)\b/g, '<span class="k">$1</span>')
        .replace(/(&#39;[^&]*?&#39;)/g, '<span class="s">$1</span>')
        .replace(/\b(cypher|id|label)\(/g, '<span class="f">$1</span>(');

    function renderPane() {
        document.querySelectorAll("#paneTabs button").forEach(b => b.setAttribute("aria-selected", b.dataset.pane === paneTab));
        const pane = $("pane");
        pane.style.animation = "none"; void pane.offsetWidth; pane.style.animation = "";
        if (!O) return;
        if (paneTab === "cypher") { pane.innerHTML = cypherPane(); return; }
        if (paneTab === "storage") { pane.innerHTML = storagePane(); return; }
        pane.innerHTML = detailsPane();
    }

    function detailsPane() {
        if (!selected) return `<h2>Welcome</h2>
            <p>This studio reads the <b>${esc(O.Ontology.Name)}</b> ontology from PostgreSQL tables and draws its graph from Apache AGE.</p>
            <div class="hint">
              <div><b>1</b><span>Click an entity in the graph or in the list to see its properties, relations and rules.</span></div>
              <div><b>2</b><span>Switch on <b>Properties</b> and <b>Rules</b> to add them to the graph.</span></div>
              <div><b>3</b><span>Press <b>▶ Tour</b> to walk through every entity, or open <b>Cypher</b> to see the queries.</span></div>
            </div>`;
        const s = selected;
        if (s.kind === "entity") {
            const e = entityById(s.id), props = O.Properties.filter(p => p.EntityId === e.Id);
            const out = O.Relations.filter(r => r.FromEntityId === e.Id), inc = O.Relations.filter(r => r.ToEntityId === e.Id);
            const rules = O.Rules.filter(r => r.EntityId === e.Id);
            return `<h2><span class="dot" style="width:14px;height:14px;background:${colorOf(e.Id)}"></span>${esc(e.Name)}</h2>
              <p>${esc(e.Description)}</p>
              <div class="src"><span class="pg">entity.id = ${e.Id}</span><span class="age">AGE node ${esc(nodeIdOfEntity(e.Id))}</span></div>
              <div><h3>Properties · ${props.length}</h3><table class="props"><thead><tr><th>Name</th><th>Type</th><th></th></tr></thead><tbody>
                ${props.map(p => `<tr><td>${esc(p.Name)}${p.AllowedValues ? `<div class="type" style="color:var(--mut)">${esc(p.AllowedValues)}</div>` : ""}</td><td class="type">${esc(p.DataType)}</td><td class="need">${p.IsRequired ? "required" : ""}</td></tr>`).join("")}
              </tbody></table></div>
              <div><h3>Relations · ${out.length + inc.length}</h3>
                ${out.map(r => relBtn(r, e.Name, r.ToName, "→")).join("")}${inc.map(r => relBtn(r, r.FromName, e.Name, "→")).join("") || ""}
                ${out.length + inc.length ? "" : '<p style="color:var(--mut)">No relations.</p>'}</div>
              <div><h3>Rules · ${rules.length}</h3>${rules.map(ruleCard).join("") || '<p style="color:var(--mut)">No rules on this entity.</p>'}</div>`;
        }
        if (s.kind === "relation") {
            const r = O.Relations.find(x => x.Id === s.id), edge = G.Edges.find(x => x.RelationId === r.Id);
            return `<h2>${esc(r.Name)}</h2>
              <div class="big-rel"><span>${esc(r.FromName)}</span><em>${esc(r.Name)} →</em><span>${esc(r.ToName)}</span></div>
              <p>Cardinality: <b>${esc(r.Cardinality || "—")}</b></p>
              <div class="src"><span class="pg">relation.id = ${r.Id}</span><span class="age">AGE edge ${esc(edge ? edge.Id : "—")}</span></div>
              <div><h3>Ends</h3>
                <button type="button" class="rel" data-go-entity="${r.FromEntityId}"><b>${esc(r.FromName)}</b><span style="color:var(--mut)">from</span></button>
                <button type="button" class="rel" data-go-entity="${r.ToEntityId}"><b>${esc(r.ToName)}</b><span style="color:var(--mut)">to</span></button></div>`;
        }
        if (s.kind === "property") {
            const p = O.Properties.find(x => x.Id === s.id), e = entityById(p.EntityId);
            return `<h2>${esc(p.Name)}</h2><p>Property of <b>${esc(e.Name)}</b></p>
              <div class="src"><span class="pg">property.id = ${p.Id}</span></div>
              <table class="props"><tbody><tr><th>Type</th><td class="type">${esc(p.DataType)}</td></tr><tr><th>Required</th><td>${p.IsRequired ? "Yes" : "No"}</td></tr>
              ${p.AllowedValues ? `<tr><th>Allowed</th><td class="type">${esc(p.AllowedValues)}</td></tr>` : ""}</tbody></table>
              <button type="button" class="rel" data-go-entity="${e.Id}"><b>${esc(e.Name)}</b><span style="color:var(--mut)">open entity</span></button>`;
        }
        const r = O.Rules.find(x => x.Id === s.id);
        return `<h2>${esc(r.Code)}</h2>${ruleCard(r)}
            <div class="src"><span class="pg">rule.id = ${r.Id}</span></div>
            <button type="button" class="rel" data-go-entity="${r.EntityId}"><b>${esc(r.EntityName)}</b><span style="color:var(--mut)">checked entity</span></button>
            <p style="color:var(--mut);font-size:13px">The expression is stored as text. The rule engine evaluates it against real records; it is not run by the database.</p>`;
    }

    const relBtn = (r, from, to) => `<button type="button" class="rel" data-go-relation="${r.Id}"><b>${esc(from)}</b><em>${esc(r.Name)}</em><b>${esc(to)}</b></button>`;
    const ruleCard = r => `<div class="rule"><div class="top"><b>${esc(r.Code)}</b><span class="sev ${esc(r.Severity)}">${esc(r.Severity)}</span></div>
        <p>${esc(r.Description)}</p><pre style="margin-top:8px">${esc(r.Expression)}</pre></div>`;

    function cypherPane() {
        let ctx = "";
        if (selected && selected.kind === "entity") {
            const e = entityById(selected.id);
            ctx = `<div><h3>Neighbours of ${esc(e.Name)}</h3><pre>${kw(`SELECT * FROM cypher('${G.GraphName}', $$
    MATCH (e:Entity {name: '${e.Name}'})-[r]-(other:Entity)
    RETURN other.name, label(r)
$$) AS (other agtype, relation agtype);`)}</pre></div>`;
        }
        return `<h2>Cypher</h2><p>The graph is read from Apache AGE with these queries. Cypher runs inside SQL through the <code>cypher()</code> function.</p>
            ${ctx}
            <div><h3>Nodes</h3><pre>${kw(G.Cypher.nodes)}</pre></div>
            <div><h3>Edges</h3><pre>${kw(G.Cypher.edges)}</pre></div>
            <div><h3>Run first, every session</h3><pre>${kw(`LOAD 'age';\nSET search_path = public, ag_catalog, "$user";`)}</pre></div>`;
    }

    function storagePane() {
        return `<h2>Storage</h2><p>One PostgreSQL database holds both copies.</p>
            <div class="flow">
              <div><i>tables</i><span><b>Master copy</b> · ontology, entity, property, relation, rule</span></div>
              <div><i>AGE</i><span><b>Graph copy</b> · Entity nodes and relation edges in <code>${esc(G.GraphName)}</code></span></div>
              <div><i>link</i><span>Nodes carry <code>entity_id</code>, edges carry <code>relation_id</code></span></div>
            </div>
            ${Object.entries(O.Sql).map(([t, q]) => `<div><h3>${esc(t)} table</h3><pre>${kw(q)}</pre></div>`).join("")}`;
    }

    // ---------- tour ----------
    function tour() {
        if (touring) { clearInterval(touring); touring = null; $("tour").textContent = "▶ Tour"; return; }
        let i = 0;
        const next = () => { const e = O.Entities[i % O.Entities.length]; paneTab = "details"; select("entity", e.Id); i++; };
        next();
        touring = setInterval(next, 2600);
        $("tour").textContent = "■ Stop";
    }

    // ---------- events ----------
    $("sideTabs").addEventListener("click", e => {
        const t = e.target.closest("button"); if (!t) return;
        sideTab = t.dataset.tab;
        document.querySelectorAll("#sideTabs button").forEach(b => b.setAttribute("aria-selected", b === t));
        renderList();
    });
    $("paneTabs").addEventListener("click", e => { const t = e.target.closest("button"); if (!t) return; paneTab = t.dataset.pane; renderPane(); });
    $("list").addEventListener("click", e => { const c = e.target.closest(".card"); if (c) select(c.dataset.kind, +c.dataset.id); });
    $("pane").addEventListener("click", e => {
        const a = e.target.closest("[data-go-entity]"), b = e.target.closest("[data-go-relation]");
        if (a) select("entity", +a.dataset.goEntity);
        if (b) select("relation", +b.dataset.goRelation);
    });
    $("search").addEventListener("input", () => O && renderList());
    $("layouts").addEventListener("click", e => {
        const t = e.target.closest("button"); if (!t || !cy) return;
        layoutName = t.dataset.layout;
        document.querySelectorAll("#layouts button").forEach(b => b.setAttribute("aria-pressed", b === t));
        runLayout();
    });
    $("tProps").addEventListener("change", () => cy && rebuild());
    $("tRules").addEventListener("change", () => cy && rebuild());
    $("fit").addEventListener("click", () => cy && cy.animate({ fit: { eles: cy.elements(), padding: 60 }, duration: reduceMotion ? 0 : 500 }));
    $("tour").addEventListener("click", () => O && tour());

    load();
})();
