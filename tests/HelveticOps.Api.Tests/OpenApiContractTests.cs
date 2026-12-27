using System.Text.Json;
using System.Text.Json.Nodes;
using HelveticOps.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace HelveticOps.Api.Tests;

public sealed class OpenApiContractTests : IAsyncLifetime
{
    private WebApplicationFactory<Program> factory = null!;
    private HttpClient client = null!;

    public Task InitializeAsync()
    {
        factory = new WebApplicationFactory<Program>()
            .WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Development");
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll<DbContextOptions<OperationsDbContext>>();
                    services.RemoveAll<OperationsDbContext>();
                    services.AddDbContext<OperationsDbContext>(options =>
                        options.UseSqlServer(
                            "Server=127.0.0.1,65000;Database=operations-openapi;User Id=sa;Password=Invalid-password-1!;TrustServerCertificate=True;Connection Timeout=1"));
                    services.AddAuthentication(options =>
                    {
                        options.DefaultAuthenticateScheme = TestAuthenticationHandler.SchemeName;
                        options.DefaultChallengeScheme = TestAuthenticationHandler.SchemeName;
                    }).AddScheme<AuthenticationSchemeOptions, TestAuthenticationHandler>(TestAuthenticationHandler.SchemeName, _ => { });
                });
            });
        client = factory.CreateClient();
        return Task.CompletedTask;
    }

    public async Task DisposeAsync()
    {
        client.Dispose();
        await factory.DisposeAsync();
    }

    [Fact]
    public async Task Checked_in_openapi_document_matches_live_swagger_output()
    {
        var liveSwagger = await client.GetStringAsync("/swagger/v1/swagger.json");
        var checkedInPath = Path.Combine(FindRepositoryRoot(), "web", "openapi.json");
        var checkedInSwagger = await File.ReadAllTextAsync(checkedInPath);

        var liveJson = JsonNode.Parse(liveSwagger);
        var checkedInJson = JsonNode.Parse(checkedInSwagger);

        Assert.True(
            JsonNode.DeepEquals(checkedInJson, liveJson),
            $"web/openapi.json is out of sync with live /swagger/v1/swagger.json. Regenerate {checkedInPath} and run npm run api:generate --prefix web.");
    }

    [Fact]
    public async Task Swagger_exposes_summary_audit_and_parameter_descriptions()
    {
        using var json = JsonDocument.Parse(await client.GetStringAsync("/swagger/v1/swagger.json"));
        var paths = json.RootElement.GetProperty("paths");

        Assert.True(paths.TryGetProperty("/api/work-orders/summary", out _));
        Assert.True(paths.TryGetProperty("/api/work-orders/{id}/audit-events", out _));

        var listParameters = paths.GetProperty("/api/work-orders")
            .GetProperty("get").GetProperty("parameters").EnumerateArray().ToArray();
        Assert.Contains(listParameters, parameter =>
            parameter.GetProperty("name").GetString()!.Equals("pageSize", StringComparison.OrdinalIgnoreCase) &&
            parameter.GetProperty("description").GetString() == "Items per page, from 1 to 100.");

        var auditParameters = paths.GetProperty("/api/work-orders/{id}/audit-events")
            .GetProperty("get").GetProperty("parameters").EnumerateArray().ToArray();
        Assert.Contains(auditParameters, parameter =>
            parameter.GetProperty("name").GetString() == "id" &&
            parameter.GetProperty("description").GetString() == "Work-order identifier.");
    }

    private static string FindRepositoryRoot()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null)
        {
            if (File.Exists(Path.Combine(directory.FullName, "HelveticOps.sln")))
                return directory.FullName;
            directory = directory.Parent;
        }

        throw new InvalidOperationException("Unable to locate repository root containing HelveticOps.sln.");
    }
}
