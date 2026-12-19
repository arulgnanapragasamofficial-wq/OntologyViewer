-- =====================================================================
-- Attendance ontology: full database setup
-- Run this once in DBeaver (Alt + X) on the "attendance" database.
-- Creates the 5 ontology tables (master copy) and the Apache AGE graph.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS age;
LOAD 'age';
SET search_path = public, ag_catalog, "$user";

-- ---------- 1. Tables (master copy) ----------
CREATE TABLE ontology (
    id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name        VARCHAR(100) NOT NULL,
    description TEXT
);

CREATE TABLE entity (
    id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ontology_id INT NOT NULL REFERENCES ontology(id),
    name        VARCHAR(100) NOT NULL,
    description TEXT
);

CREATE TABLE property (
    id             INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    entity_id      INT NOT NULL REFERENCES entity(id),
    name           VARCHAR(100) NOT NULL,
    data_type      VARCHAR(20)  NOT NULL,   -- string, date, number, bool, enum
    is_required    BOOLEAN      NOT NULL DEFAULT false,
    allowed_values TEXT                     -- only for enum
);

CREATE TABLE relation (
    id             INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ontology_id    INT NOT NULL REFERENCES ontology(id),
    from_entity_id INT NOT NULL REFERENCES entity(id),
    name           VARCHAR(50) NOT NULL,
    to_entity_id   INT NOT NULL REFERENCES entity(id),
    cardinality    VARCHAR(20)
);

CREATE TABLE rule (
    id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ontology_id INT NOT NULL REFERENCES ontology(id),
    entity_id   INT NOT NULL REFERENCES entity(id),
    code        VARCHAR(20) NOT NULL,
    description TEXT NOT NULL,
    expression  TEXT NOT NULL,
    severity    VARCHAR(10) NOT NULL CHECK (severity IN ('fail','flag'))
);

-- ---------- 2. Data ----------
INSERT INTO ontology (name, description)
VALUES ('Attendance', 'Tracks students, classes, teachers and attendance');

INSERT INTO entity (ontology_id, name, description) VALUES
(1, 'Student',          'A learner who attends classes'),
(1, 'Teacher',          'A person who teaches a class'),
(1, 'Class',            'A subject session, e.g. Maths - Grade 8A'),
(1, 'AttendanceRecord', 'Present or absent mark for one student on one day');

INSERT INTO property (entity_id, name, data_type, is_required, allowed_values)
SELECT e.id, v.name, v.data_type, v.is_required, v.allowed_values
FROM (VALUES
  ('Student',          'roll_no',     'string', true,  NULL),
  ('Student',          'name',        'string', true,  NULL),
  ('Student',          'grade',       'string', false, NULL),
  ('Teacher',          'employee_id', 'string', true,  NULL),
  ('Teacher',          'name',        'string', true,  NULL),
  ('Class',            'class_code',  'string', true,  NULL),
  ('Class',            'subject',     'string', true,  NULL),
  ('AttendanceRecord', 'date',        'date',   true,  NULL),
  ('AttendanceRecord', 'status',      'enum',   true,  'Present,Absent,Leave'),
  ('AttendanceRecord', 'remarks',     'string', false, NULL)
) AS v(entity_name, name, data_type, is_required, allowed_values)
JOIN entity e ON e.name = v.entity_name;

INSERT INTO relation (ontology_id, from_entity_id, name, to_entity_id, cardinality)
SELECT 1, f.id, v.name, t.id, v.cardinality
FROM (VALUES
  ('Student',          'ATTENDS',    'Class',   'many-to-many'),
  ('Teacher',          'TEACHES',    'Class',   'one-to-many'),
  ('AttendanceRecord', 'BELONGS_TO', 'Student', 'many-to-one'),
  ('AttendanceRecord', 'FOR_CLASS',  'Class',   'many-to-one')
) AS v(from_name, name, to_name, cardinality)
JOIN entity f ON f.name = v.from_name
JOIN entity t ON t.name = v.to_name;

INSERT INTO rule (ontology_id, entity_id, code, description, expression, severity)
SELECT 1, e.id, v.code, v.description, v.expression, v.severity
FROM (VALUES
  ('Student',          'R-A1', 'Attendance must be at least 75%',
                               'Student.attendancePercent >= 75', 'flag'),
  ('AttendanceRecord', 'R-A2', 'An absence needs a reason in remarks',
                               'AttendanceRecord.status != ''Absent'' || AttendanceRecord.remarks != null', 'flag')
) AS v(entity_name, code, description, expression, severity)
JOIN entity e ON e.name = v.entity_name;

-- ---------- 3. Graph (Apache AGE) ----------
SELECT create_graph('attendance_graph');

SELECT * FROM cypher('attendance_graph', $$
    CREATE (:Entity {name: 'Student',          entity_id: 1}),
           (:Entity {name: 'Teacher',          entity_id: 2}),
           (:Entity {name: 'Class',            entity_id: 3}),
           (:Entity {name: 'AttendanceRecord', entity_id: 4})
$$) AS (result agtype);

SELECT * FROM cypher('attendance_graph', $$
    MATCH (a:Entity {name: 'Student'}), (b:Entity {name: 'Class'})
    CREATE (a)-[:ATTENDS {relation_id: 1}]->(b)
$$) AS (result agtype);

SELECT * FROM cypher('attendance_graph', $$
    MATCH (a:Entity {name: 'Teacher'}), (b:Entity {name: 'Class'})
    CREATE (a)-[:TEACHES {relation_id: 2}]->(b)
$$) AS (result agtype);

SELECT * FROM cypher('attendance_graph', $$
    MATCH (a:Entity {name: 'AttendanceRecord'}), (b:Entity {name: 'Student'})
    CREATE (a)-[:BELONGS_TO {relation_id: 3}]->(b)
$$) AS (result agtype);

SELECT * FROM cypher('attendance_graph', $$
    MATCH (a:Entity {name: 'AttendanceRecord'}), (b:Entity {name: 'Class'})
    CREATE (a)-[:FOR_CLASS {relation_id: 4}]->(b)
$$) AS (result agtype);

-- ---------- 4. Check ----------
SELECT * FROM cypher('attendance_graph', $$
    MATCH (a:Entity)-[r]->(b:Entity)
    RETURN a.name, label(r), b.name
$$) AS (from_entity agtype, relation agtype, to_entity agtype);
