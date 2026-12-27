using System.Net;
using System.Text.Json;
using HelveticOps.Infrastructure.Persistence;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace HelveticOps.Api.Tests;

public sealed class HealthEndpointTests : IAsyncLifetime
{
    private WebApplicationFactory<Program> factory = null!;
    private HttpClient client = null!;

    public Task InitializeAsync()
    {
        factory = new WebApplicationFactory<Program>()
            .WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Testing");
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll<DbContextOptions<OperationsDbContext>>();
                    services.RemoveAll<OperationsDbContext>();
                    services.AddDbContext<OperationsDbContext>(options =>
                        options.UseSqlServer(
                            "Server=127.0.0.1,65000;Database=operations-health;User Id=sa;Password=Invalid-password-1!;TrustServerCertificate=True;Connection Timeout=1"));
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
    public async Task Swagger_keeps_work_order_parameter_descriptions()
    {
        using var developmentFactory = factory.WithWebHostBuilder(builder => builder.UseEnvironment("Development"));
        using var developmentClient = developmentFactory.CreateClient();
        using var json = JsonDocument.Parse(await developmentClient.GetStringAsync("/swagger/v1/swagger.json"));
        var paths = json.RootElement.GetProperty("paths");
        var listParameters = paths.GetProperty("/api/work-orders")
            .GetProperty("get").GetProperty("parameters").EnumerateArray().ToArray();
        Assert.Contains(listParameters, parameter =>
            parameter.GetProperty("name").GetString()!.Equals("pageSize", StringComparison.OrdinalIgnoreCase) &&
            parameter.GetProperty("description").GetString() == "Items per page, from 1 to 100.");
        var getParameters = paths.GetProperty("/api/work-orders/{id}")
            .GetProperty("get").GetProperty("parameters").EnumerateArray().ToArray();
        Assert.Contains(getParameters, parameter =>
            parameter.GetProperty("name").GetString() == "id" &&
            parameter.GetProperty("description").GetString() == "Work-order identifier.");
    }

    [Fact]
    public async Task Liveness_does_not_require_database_connectivity()
    {
        var response = await client.GetAsync("/health/live");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Readiness_keeps_database_connectivity_semantics()
    {
        var response = await client.GetAsync("/health/ready");

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
    }

    [Fact]
    public async Task Operational_readiness_route_uses_database_connectivity_semantics()
    {
        var response = await client.GetAsync("/api/ops/ready");

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
    }
}
