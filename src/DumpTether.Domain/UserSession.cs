namespace DumpTether.Domain;

public sealed class UserSession
{
    private UserSession()
    {
    }

    private UserSession(
        Guid id,
        Guid userId,
        DateTimeOffset createdAt,
        DateTimeOffset expiresAt,
        string sessionTokenHash,
        UserSessionType sessionType,
        string? userAgent,
        string? ipAddressHash,
        string? deviceName,
        string? signInCountry)
    {
        Id = id;
        UserId = userId;
        CreatedAt = createdAt;
        ExpiresAt = expiresAt;
        LastSeenAt = createdAt;
        SessionTokenHash = sessionTokenHash;
        SessionType = sessionType;
        UserAgent = userAgent;
        IpAddressHash = ipAddressHash;
        DeviceName = deviceName;
        SignInCountry = NormalizeCountry(signInCountry);
    }

    public Guid Id { get; private set; }

    public Guid UserId { get; private set; }

    public DateTimeOffset CreatedAt { get; private set; }

    public DateTimeOffset ExpiresAt { get; private set; }

    public DateTimeOffset? RevokedAt { get; private set; }

    public DateTimeOffset LastSeenAt { get; private set; }

    public string SessionTokenHash { get; private set; } = string.Empty;

    public UserSessionType SessionType { get; private set; } = UserSessionType.Browser;

    public string? UserAgent { get; private set; }

    public string? IpAddressHash { get; private set; }

    public string? DeviceName { get; private set; }

    public string? SignInCountry { get; private set; }

    private static string? NormalizeCountry(string? value)
    {
        if (value is not { Length: 2 } || !value.All(char.IsAsciiLetter))
        {
            return null;
        }

        // ISO 3166-1 alpha-2. Excludes unknown, reserved and anonymizer codes.
        const string countries =
            " AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
            "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
            "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
            "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ " +
            "NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW " +
            "SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ " +
            "UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW ";
        var code = value.ToUpperInvariant();
        return countries.Contains($" {code} ", StringComparison.Ordinal) ? code : null;
    }

    public static UserSession Create(
        Guid userId,
        string sessionTokenHash,
        DateTimeOffset createdAt,
        DateTimeOffset expiresAt,
        UserSessionType sessionType = UserSessionType.Browser,
        string? userAgent = null,
        string? ipAddressHash = null,
        string? deviceName = null,
        string? signInCountry = null)
    {
        DomainGuards.NotEmpty(userId, nameof(userId));

        if (expiresAt <= createdAt)
        {
            throw new ArgumentException("Session expiry must be after creation.", nameof(expiresAt));
        }

        return new UserSession(
            Guid.NewGuid(),
            userId,
            createdAt,
            expiresAt,
            DomainGuards.NotBlank(sessionTokenHash, nameof(sessionTokenHash)),
            sessionType,
            Truncate(DomainGuards.OptionalTrimmed(userAgent), 512),
            DomainGuards.OptionalTrimmed(ipAddressHash),
            Truncate(DomainGuards.OptionalTrimmed(deviceName), 120),
            signInCountry);
    }

    public bool IsUsable(DateTimeOffset now)
    {
        return RevokedAt is null && ExpiresAt > now;
    }

    public void MarkSeen(DateTimeOffset seenAt)
    {
        LastSeenAt = seenAt;
    }

    public void Revoke(DateTimeOffset revokedAt)
    {
        RevokedAt ??= revokedAt;
        LastSeenAt = revokedAt;
    }

    private static string? Truncate(string? value, int maxLength)
    {
        return value is null || value.Length <= maxLength
            ? value
            : value[..maxLength];
    }
}
