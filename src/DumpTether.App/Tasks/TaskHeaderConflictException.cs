namespace DumpTether.App.Tasks;

public sealed class TaskHeaderConflictException(Exception? inner = null)
    : InvalidOperationException("The task has changed. Refresh before trying again.", inner);
