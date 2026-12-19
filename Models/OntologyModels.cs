namespace OntologyViewer.Models;

// ---------- Rows read from the PostgreSQL tables (the master copy) ----------
public record OntologyInfo(int Id, string Name, string? Description);

public record EntityRow(int Id, string Name, string? Description);

public record PropertyRow(int Id, int EntityId, string Name, string DataType, bool IsRequired, string? AllowedValues);

public record RelationRow(int Id, int FromEntityId, string FromName, string Name, int ToEntityId, string ToName, string? Cardinality);

public record RuleRow(int Id, int EntityId, string EntityName, string Code, string Description, string Expression, string Severity);

public record OntologyData(
    OntologyInfo Ontology,
    List<EntityRow> Entities,
    List<PropertyRow> Properties,
    List<RelationRow> Relations,
    List<RuleRow> Rules,
    Dictionary<string, string> Sql);          // the SQL we ran, shown in the UI

// ---------- Data read from the Apache AGE graph ----------
public record GraphNode(string Id, string Name, int EntityId);

public record GraphEdge(string Id, string Source, string Target, string Label, int RelationId);

public record GraphData(
    string GraphName,
    List<GraphNode> Nodes,
    List<GraphEdge> Edges,
    Dictionary<string, string> Cypher);       // the Cypher we ran, shown in the UI
