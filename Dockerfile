FROM node:24-alpine AS web
WORKDIR /source
COPY src/Endpoint.Web/package*.json ./
RUN npm ci
COPY src/Endpoint.Web/ ./
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /source
COPY src/Endpoint.Api/Endpoint.Api.csproj src/Endpoint.Api/
RUN dotnet restore src/Endpoint.Api/Endpoint.Api.csproj
COPY src/Endpoint.Api/ src/Endpoint.Api/
RUN dotnet publish src/Endpoint.Api/Endpoint.Api.csproj -c Release -o /app --no-restore
COPY --from=web /source/dist/ /app/wwwroot/

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
USER root
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/ .
RUN mkdir -p /app/keys && chown $APP_UID /app/keys
USER $APP_UID
EXPOSE 8080
ENV ASPNETCORE_URLS=http://+:8080
ENTRYPOINT ["dotnet", "Endpoint.Api.dll"]
