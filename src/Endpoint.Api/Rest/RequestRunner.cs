using Endpoint.Api.Organization;

namespace Endpoint.Api.Rest;

// In-memory, bounded run history. Never persists request URLs, bodies, headers or credentials.
public sealed class RequestRunner(IRestExecutor executor, IHostApplicationLifetime lifetime, IRequestHistory history)
{
    private readonly object gate = new();
    private readonly Dictionary<string, ActiveRun> runs = [];
    private const int MaxHistory = 10;
    private static readonly TimeSpan MaxDuration = TimeSpan.FromMinutes(10);
    private static readonly TimeSpan Retention = TimeSpan.FromMinutes(15);

    public RunStatus Start(WorkspaceScope workspace, RunRequest request)
    {
        executor.ValidateForRun(request.Request);
        if (request.Count is < 1 or > 50)
            throw new RestValidationException("Request count must be from 1 to 50.");
        if (request.IntervalSeconds is < 1 or > 60)
            throw new RestValidationException("Interval must be from 1 to 60 seconds.");
        if ((request.Count - 1) * request.IntervalSeconds >= MaxDuration.TotalSeconds)
            throw new RestValidationException("Choose a count and interval that fit within the 10-minute run limit.");
        if (request.Count > 1 && request.Request!.Method is not ("GET" or "HEAD" or "OPTIONS") &&
            !request.ConfirmNonIdempotent)
            throw new RestValidationException("Explicitly confirm repeating requests that can modify data.");

        lock (gate)
        {
            Prune();
            if (runs.Values.Any(run => !run.IsFinished))
                throw new RestValidationException("Only one request runner may be active at a time.");
            var run = new ActiveRun(Guid.NewGuid().ToString("N"), workspace, request.Count);
            runs.Add(run.Id, run);
            // This operation is independent of the initiating HTTP request.
            _ = RunAsync(run, request.Request!, request.IntervalSeconds);
            return run.Snapshot();
        }
    }

    public RunStatus? Get(WorkspaceScope workspace, string id)
    {
        lock (gate)
        {
            Prune();
            return runs.TryGetValue(id, out var run) && run.Workspace == workspace ? run.Snapshot() : null;
        }
    }

    public RunStatus? Cancel(WorkspaceScope workspace, string id)
    {
        lock (gate)
        {
            Prune();
            if (!runs.TryGetValue(id, out var run) || run.Workspace != workspace) return null;
            run.Cancel();
            return run.Snapshot();
        }
    }

    public void CancelWorkspace(WorkspaceScope workspace)
    {
        lock (gate)
        {
            foreach (var run in runs.Values.Where(run => run.Workspace == workspace)) run.Cancel();
        }
    }

    private async Task RunAsync(ActiveRun run, RestRequest request, int interval)
    {
        using var duration = CancellationTokenSource.CreateLinkedTokenSource(run.Token, lifetime.ApplicationStopping);
        duration.CancelAfter(MaxDuration);
        string terminal = "completed";
        try
        {
            for (var i = 1; i <= run.Total; i++)
            {
                duration.Token.ThrowIfCancellationRequested();
                if (i > 1) await Task.Delay(TimeSpan.FromSeconds(interval), duration.Token);
                var result = await executor.ExecuteAsync(request, duration.Token);
                if (!await history.RecordAsync(run.Workspace, request, result, run.Id))
                    result = result with { HistoryWarning = "Response received, but request history could not be saved." };
                run.AddResult(i, result);
                // A policy failure or network failure must not repeatedly contact an unreachable target.
                if (result.StatusCode is 0 or 429)
                {
                    terminal = "failed";
                    break;
                }
            }
        }
        catch (OperationCanceledException)
        {
            terminal = run.Token.IsCancellationRequested || lifetime.ApplicationStopping.IsCancellationRequested
                ? "cancelled" : "failed";
        }
        catch (RestValidationException) { terminal = "failed"; }
        catch (Exception) { terminal = "failed"; } // The run state must terminate even on unexpected failure.
        finally { run.Finish(terminal); }
    }

    private void Prune()
    {
        var now = DateTimeOffset.UtcNow;
        foreach (var run in runs.Values.Where(r => r.IsFinished && r.FinishedAt < now - Retention).ToArray())
        {
            runs.Remove(run.Id);
            run.Dispose();
        }
        foreach (var run in runs.Values.Where(r => r.IsFinished)
            .OrderByDescending(r => r.FinishedAt).Skip(MaxHistory - 1).ToArray())
        {
            runs.Remove(run.Id);
            run.Dispose();
        }
    }

    private sealed class ActiveRun(string id, WorkspaceScope workspace, int total) : IDisposable
    {
        private readonly object sync = new();
        private readonly CancellationTokenSource cancel = new();
        private readonly List<RunIteration> results = [];
        private readonly DateTimeOffset started = DateTimeOffset.UtcNow;
        private DateTimeOffset? finished;
        private string state = "running";
        private RestResponse? last;
        public string Id { get; } = id;
        public WorkspaceScope Workspace { get; } = workspace;
        public int Total { get; } = total;
        public CancellationToken Token => cancel.Token;
        public bool IsFinished { get { lock (sync) return finished.HasValue; } }
        public DateTimeOffset? FinishedAt { get { lock (sync) return finished; } }

        public void AddResult(int iteration, RestResponse result)
        {
            lock (sync)
            {
                results.Add(new RunIteration(iteration, result.StatusCode == 0 ? null : result.StatusCode,
                    result.ElapsedMs, result.Error));
                last = result;
            }
        }

        public void Cancel()
        {
            lock (sync)
            {
                if (finished.HasValue) return;
                state = "cancelled";
                cancel.Cancel();
            }
        }

        public void Finish(string terminal)
        {
            lock (sync)
            {
                state = cancel.IsCancellationRequested ? "cancelled" : terminal;
                finished = DateTimeOffset.UtcNow;
            }
        }

        public RunStatus Snapshot()
        {
            lock (sync)
            {
                var successful = results.Count(r => r.StatusCode is >= 200 and <= 299);
                return new RunStatus(Id, state, Total, results.Count, successful, results.Count - successful,
                    started, finished, results.ToArray(), last);
            }
        }
        public void Dispose() => cancel.Dispose();
    }
}
