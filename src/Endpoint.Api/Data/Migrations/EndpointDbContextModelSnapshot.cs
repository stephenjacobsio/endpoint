using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;

namespace Endpoint.Api.Data.Migrations;

[DbContext(typeof(EndpointDbContext))]
public sealed class EndpointDbContextModelSnapshot : ModelSnapshot
{
    protected override void BuildModel(ModelBuilder modelBuilder) => OrganizationSchemaModel.Build(modelBuilder);
}
