using System.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using OntologyViewer.Data;
using OntologyViewer.Models;

namespace OntologyViewer.Controllers;

public class HomeController : Controller
{
    private readonly IOntologyRepository _repo;
    private readonly ILogger<HomeController> _logger;

    public HomeController(IOntologyRepository repo, ILogger<HomeController> logger)
    {
        _repo = repo;
        _logger = logger;
    }

    // The single page of the app (the "studio").
    public IActionResult Index() => View();

    // Entities, properties, relations and rules from the PostgreSQL tables.
    [HttpGet("api/ontology")]
    public async Task<IActionResult> Ontology()
    {
        try
        {
            return Json(await _repo.GetOntologyAsync());
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Could not read the ontology tables");
            return StatusCode(500, new { error = "Could not read the ontology tables: " + ex.Message });
        }
    }

    // Nodes and edges from the Apache AGE graph.
    [HttpGet("api/graph")]
    public async Task<IActionResult> Graph()
    {
        try
        {
            return Json(await _repo.GetGraphAsync());
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Could not read the AGE graph");
            return StatusCode(500, new { error = "Could not read the Apache AGE graph: " + ex.Message });
        }
    }

    [ResponseCache(Duration = 0, Location = ResponseCacheLocation.None, NoStore = true)]
    public IActionResult Error()
    {
        return View(new ErrorViewModel { RequestId = Activity.Current?.Id ?? HttpContext.TraceIdentifier });
    }
}
