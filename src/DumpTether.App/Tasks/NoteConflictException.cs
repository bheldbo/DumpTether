namespace DumpTether.App.Tasks;

public sealed class NoteConflictException(Exception? inner = null)
    : InvalidOperationException("The note has changed. Refresh before trying again.", inner);
