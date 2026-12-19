using Dapper;
using Npgsql;
using OntologyViewer.Models;

namespace OntologyViewer.Data;

public interface IOntologyRepository
{
    Task<OntologyData> GetOntologyAsync();
    Task<GraphData> GetGraphAsync();
}

/// <summary>
/// Reads the ontology from PostgreSQL tables (Dapper + Npgsql)
/// and its graph from Apache AGE (Cypher inside SQL).
/// </summary>
public class OntologyRepository : IOntologyRepository
{
    private const string GraphName = "attendance_graph";
    private readonly string _connectionString;

    public OntologyRepository(IConfiguration config)
    {
        _connectionString = config.GetConnectionString("Attendance")
            ?? throw new InvalidOperationException("Connection string 'Attendance' is missing in appsettings.json.");
    }

    // ---------- SQL for the tables ----------
    private const string SqlOntology =
        "SELECT id, name, description FROM ontology ORDER BY id LIMIT 1";

    private const string SqlEntities =
        "SELECT id, name, description FROM entity WHERE ontology_id = @OntologyId ORDER BY id";

    private const string SqlProperties = """
        SELECT p.id, p.entity_id AS EntityId, p.name, p.data_type AS DataType,
               p.is_required AS IsRequired, p.allowed_values AS AllowedValues
        FROM property p
        JOIN entity e ON e.id = p.entity_id
        WHERE e.ontology_id = @OntologyId
        ORDER BY p.entity_id, p.id
        """;

    private const string SqlRelations = """
        SELECT r.id, r.from_entity_id AS FromEntityId, f.name AS FromName, r.name,
               r.to_entity_id AS ToEntityId, t.name AS ToName, r.cardinality
        FROM relation r
        JOIN entity f ON f.id = r.from_entity_id
        JOIN entity t ON t.id = r.to_entity_id
        WHERE r.ontology_id = @OntologyId
        ORDER BY r.id
        """;

    private const string SqlRules = """
        SELECT r.id, r.entity_id AS EntityId, e.name AS EntityName, r.code,
               r.description, r.expression, r.severity
        FROM rule r
        JOIN entity e ON e.id = r.entity_id
        WHERE r.ontology_id = @OntologyId
        ORDER BY r.id
        """;

    // ---------- Cypher for the graph (AGE runs Cypher inside SQL) ----------
    private const string CypherNodes = """
        SELECT gid::text, name::text, eid::text
        FROM cypher('attendance_graph', $$
            MATCH (e:Entity)
            RETURN id(e), e.name, e.entity_id
        $$) AS (gid agtype, name agtype, eid agtype)
        """;

    private const string CypherEdges = """
        SELECT eid::text, src::text, dst::text, lbl::text, rid::text
        FROM cypher('attendance_graph', $$
            MATCH (a:Entity)-[r]->(b:Entity)
            RETURN id(r), id(a), id(b), label(r), r.relation_id
        $$) AS (eid agtype, src agtype, dst agtype, lbl agtype, rid agtype)
        """;

    public async Task<OntologyData> GetOntologyAsync()
    {
        await using var con = new NpgsqlConnection(_connectionString);
        await con.OpenAsync();

        var ontology = await con.QuerySingleAsync<OntologyInfo>(SqlOntology);
        var args = new { OntologyId = ontology.Id };

        var entities   = (await con.QueryAsync<EntityRow>(SqlEntities, args)).ToList();
        var properties = (await con.QueryAsync<PropertyRow>(SqlProperties, args)).ToList();
        var relations  = (await con.QueryAsync<RelationRow>(SqlRelations, args)).ToList();
        var rules      = (await con.QueryAsync<RuleRow>(SqlRules, args)).ToList();

        var sql = new Dictionary<string, string>
        {
            ["ontology"] = SqlOntology,
            ["entity"] = SqlEntities,
            ["property"] = SqlProperties,
            ["relation"] = SqlRelations,
            ["rule"] = SqlRules
        };

        return new OntologyData(ontology, entities, properties, relations, rules, sql);
    }

    public async Task<GraphData> GetGraphAsync()
    {
        await using var con = new NpgsqlConnection(_connectionString);
        await con.OpenAsync();

        // Every new session must switch AGE on before running Cypher.
        await con.ExecuteAsync("""LOAD 'age'; SET search_path = public, ag_catalog, "$user";""");

        var nodeRows = await con.QueryAsync<(string Gid, string Name, string EntityId)>(CypherNodes);
        var edgeRows = await con.QueryAsync<(string Eid, string Src, string Dst, string Label, string RelationId)>(CypherEdges);

        var nodes = nodeRows.Select(n => new GraphNode(n.Gid, n.Name, int.Parse(n.EntityId))).ToList();
        var edges = edgeRows.Select(e => new GraphEdge(e.Eid, e.Src, e.Dst, e.Label, int.Parse(e.RelationId))).ToList();

        var cypher = new Dictionary<string, string>
        {
            ["nodes"] = CypherNodes,
            ["edges"] = CypherEdges
        };

        return new GraphData(GraphName, nodes, edges, cypher);
    }
}
