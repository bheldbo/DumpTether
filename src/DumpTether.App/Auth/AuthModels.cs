using DumpTether.Domain;

namespace DumpTether.App.Auth;

public sealed record RegisterUserRequest(
    string Email,
    string Password,
    string? DisplayName = null,
    string? InviteCode = null,
    LegalAcceptanceSubmission? LegalAcceptance = null);

public sealed record LegalAcceptanceSubmission(
    bool TermsAccepted,
    string? TermsVersion,
    bool PrivacyNoticeAcknowledged,
    string? PrivacyNoticeVersion);

public sealed record LoginUserRequest(
    string Email,
    string Password,
    string? DeviceName = null);

public sealed record AuthRequestMetadata(
    string? UserAgent = null,
    string? IpAddress = null,
    string? SignInCountry = null);

public sealed record AuthUserResponse(
    Guid Id,
    string Email,
    string DisplayName,
    DateTimeOffset CreatedAt,
    DateTimeOffset? LastLoginAt,
    DateTimeOffset? EmailConfirmedAt,
    bool HasPasswordCredential);

public sealed record AuthWorkspaceResponse(
    Guid Id,
    string Name,
    string? Color,
    WorkspaceMembershipRole Role,
    string AccessKind = WorkspaceAccessKinds.Membership,
    int SharedTaskCount = 0);

public sealed record RegisterUserResponse(
    AuthUserResponse User,
    AuthWorkspaceResponse Workspace,
    bool EmailConfirmationRequired);

public sealed record AuthSessionResponse(
    Guid Id,
    UserSessionType SessionType,
    string? DeviceName,
    DateTimeOffset CreatedAt,
    DateTimeOffset ExpiresAt,
    DateTimeOffset LastSeenAt);

public sealed record LoginUserResponse(
    AuthUserResponse User,
    IReadOnlyList<AuthWorkspaceResponse> Workspaces,
    string SessionToken,
    DateTimeOffset ExpiresAt,
    AuthSessionResponse Session);

public sealed record CurrentUserResponse(
    AuthUserResponse User,
    IReadOnlyList<AuthWorkspaceResponse> Workspaces,
    AuthSessionResponse Session);

public sealed record AuthSessionListItemResponse(
    Guid Id,
    UserSessionType SessionType,
    string? DeviceName,
    DateTimeOffset CreatedAt,
    DateTimeOffset ExpiresAt,
    DateTimeOffset LastSeenAt,
    DateTimeOffset? RevokedAt,
    bool IsCurrent);

public sealed record RevokeAuthSessionResponse(
    bool Revoked,
    bool CurrentSessionRevoked);

public sealed record AuthClientOptionsResponse(
    bool RequiresAuthentication,
    bool GuestSessionsEnabled,
    bool DevelopmentLoginEnabled,
    bool LocalDesktopLoginEnabled,
    bool EmailConfirmationEnabled,
    bool PasswordRecoveryEnabled,
    bool AccountDeletionEnabled,
    AuthSignupMode SignupMode,
    IReadOnlyList<string> OAuthProviders,
    LegalClientOptionsResponse Legal);

public sealed record LegalClientOptionsResponse(
    bool AcceptanceRequired,
    string TermsVersion,
    string PrivacyNoticeVersion,
    string OperatorName,
    string PrivacyContactEmail);

public sealed record ConfirmEmailResponse(
    Guid UserId,
    string Email,
    DateTimeOffset ConfirmedAt);

public sealed record ExternalLoginRequest(
    string Provider,
    string ProviderUserId,
    string Email,
    string? DisplayName = null,
    LegalAcceptanceSubmission? LegalAcceptance = null);

public sealed record TestEmailRequest(
    string Email);

public sealed record ForgotPasswordRequest(string Email);

public sealed record ResetPasswordRequest(string Token, string NewPassword);

public sealed record PasswordResetRequestAcceptedResponse(string Message);

public sealed record AccountDeletionStatusResponse(
    DateTimeOffset RequestedAt,
    DateTimeOffset ScheduledFor,
    DateTimeOffset? ReminderSentAt);

public sealed record RequestAccountDeletionRequest(
    string ConfirmationEmail,
    string? CurrentPassword = null);

public sealed record CurrentUserSession(
    Guid UserId,
    Guid SessionId,
    string Email,
    string DisplayName,
    UserSessionType SessionType,
    string? DeviceName,
    DateTimeOffset CreatedAt,
    DateTimeOffset ExpiresAt,
    DateTimeOffset LastSeenAt);

public sealed record UserWorkspaceMembership(
    Workspace Workspace,
    WorkspaceMembership Membership,
    string AccessKind = WorkspaceAccessKinds.Membership,
    int SharedTaskCount = 0);

public static class WorkspaceAccessKinds
{
    public const string Membership = "Membership";

    public const string TaskShare = "TaskShare";
}
