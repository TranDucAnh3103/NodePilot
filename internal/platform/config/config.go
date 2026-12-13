package config

import (
	"crypto/rand"
	"encoding/hex"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
)

type Config struct {
	Host             string
	Port             int
	DBPath           string
	JWTSecret        string
	HelperSocketPath string
	AllowedOrigins   []string
	CollectIntervalS int
	MaxWSClients     int
	WatchtowerURL    string
	WatchtowerToken  string
	GitHubRepo       string
	Version          string
	Commit           string

	// --- Power management / hibernation ---
	// IdleCollectIntervalS is the sampling interval used when no UI client is
	// watching live metrics. 0 = full hibernation (collector sleeps until a
	// client asks for data; history & alerts pause while idle).
	IdleCollectIntervalS int
	// ActiveGraceS keeps the collector in active mode for a short time after
	// the last viewer leaves, so quick tab switches do not thrash.
	ActiveGraceS int
	// MemoryLimitMiB is a soft Go runtime memory limit (GOMEMLIMIT) used to
	// keep RSS inside the hardware budget. 0 = disabled.
	MemoryLimitMiB int

	// --- Cross-origin UI (e.g. Vercel-hosted frontend) ---
	CookieSecure   bool
	CookieSameSite string

	// --- Sprint 3 ---
	BackupDir       string
	BackupKeep      int
	TasksConfigPath string
	FileRoots       string
	Production      bool

	// --- Cloudflare Access SSO ---
	CFAccessTeamDomain    string
	CFAccessAUD           string
	CFAccessAllowedEmails []string

	// --- Power & Energy Estimation ---
	PowerIdleWatts       float64
	PowerMaxWatts        float64
	ElectricityVndPerKWh int64
}

var GitCommit = "dev"

func LoadConfig() *Config {
	host := getEnv("HSCC_HOST", "127.0.0.1")
	portStr := getEnv("HSCC_PORT", "17880")

	// HSCC_ADDR (host:port) takes precedence - used by the Docker image.
	if addr := os.Getenv("HSCC_ADDR"); addr != "" {
		if h, p, err := net.SplitHostPort(addr); err == nil {
			host = h
			portStr = p
		}
	}

	port, err := strconv.Atoi(portStr)
	if err != nil {
		port = 17880
	}

	dbPath := getEnv("HSCC_DB_PATH", "./data/hscc.db")
	jwtSecret := getEnv("HSCC_JWT_SECRET", "")
	if jwtSecret == "" {
		// Generate random ephemeral secret if not set
		b := make([]byte, 32)
		_, _ = rand.Read(b)
		jwtSecret = hex.EncodeToString(b)
	}

	helperSocket := getEnv("HSCC_HELPER_SOCKET", "/run/hscc/helper.sock")
	if _, err := os.Stat("/run/hscc"); os.IsNotExist(err) {
		helperSocket = "./data/helper.sock"
	}

	production := runtime.GOOS == "linux" && dirExists("/etc/hscc")

	origins := []string{
		"http://127.0.0.1:17880",
		"http://localhost:17880",
		"http://100.123.94.61:17880",
		"http://localhost:5173",
		"http://127.0.0.1:5173",
		"https://*.vercel.app",
		"https://vercel.app",
	}
	for _, o := range strings.Split(os.Getenv("HSCC_ALLOWED_ORIGINS"), ",") {
		o = strings.TrimRight(strings.TrimSpace(o), "/")
		if o != "" {
			origins = append(origins, o)
		}
	}

	dataDir := filepath.Dir(dbPath)
	backupDir := getEnv("HSCC_BACKUP_DIR", "")
	if backupDir == "" {
		if production {
			backupDir = "/var/lib/hscc/backups"
		} else {
			backupDir = filepath.Join(dataDir, "backups")
		}
	}

	tasksPath := getEnv("HSCC_TASKS_CONFIG", "")
	if tasksPath == "" {
		if production {
			tasksPath = "/etc/hscc/tasks.yaml"
		} else {
			tasksPath = filepath.Join(dataDir, "tasks.yaml")
		}
	}

	fileRoots := getEnv("HSCC_FILE_ROOTS", "")
	if fileRoots == "" {
		fileRoots = "managed=" + filepath.Join(dataDir, "managed")
	}

	var cfAllowEmails []string
	for _, e := range strings.Split(os.Getenv("HSCC_CF_ACCESS_ALLOW_EMAILS"), ",") {
		e = strings.TrimSpace(e)
		if e != "" {
			cfAllowEmails = append(cfAllowEmails, e)
		}
	}

	return &Config{
		Host:                 host,
		Port:                 port,
		DBPath:               dbPath,
		JWTSecret:            jwtSecret,
		HelperSocketPath:     helperSocket,
		AllowedOrigins:       origins,
		CollectIntervalS:     getInt("HSCC_COLLECT_INTERVAL_S", 3, 1),
		MaxWSClients:         getInt("HSCC_MAX_WS_CLIENTS", 3, 1),
		WatchtowerURL:        getEnv("WATCHTOWER_HTTP_URL", "http://watchtower:8080"),
		WatchtowerToken:      getEnv("WATCHTOWER_HTTP_TOKEN", "nodepilot-secret-watchtower-token"),
		GitHubRepo:           getEnv("GITHUB_REPOSITORY", detectGitRepository()),
		Version:              getEnv("HSCC_VERSION", "v1.0.0"),
		Commit:               getEnv("HSCC_COMMIT", detectGitCommit()),
		IdleCollectIntervalS: getInt("HSCC_IDLE_COLLECT_INTERVAL_S", 60, 0),
		ActiveGraceS:         getInt("HSCC_ACTIVE_GRACE_S", 30, 0),
		MemoryLimitMiB:       getInt("HSCC_MEMORY_LIMIT_MIB", 100, 0),
		CookieSecure:         getBool("HSCC_COOKIE_SECURE", false),
		CookieSameSite:       normalizeSameSite(getEnv("HSCC_COOKIE_SAMESITE", "Strict")),
		BackupDir:            backupDir,
		BackupKeep:           getInt("HSCC_BACKUP_KEEP", 5, 1),
		TasksConfigPath:      tasksPath,
		FileRoots:             fileRoots,
		Production:            production,
		CFAccessTeamDomain:    getEnv("HSCC_CF_ACCESS_TEAM_DOMAIN", ""),
		CFAccessAUD:           getEnv("HSCC_CF_ACCESS_AUD", ""),
		CFAccessAllowedEmails: cfAllowEmails,
		PowerIdleWatts:        getFloat("HSCC_POWER_IDLE_W", 12.0, 1.0),
		PowerMaxWatts:         getFloat("HSCC_POWER_MAX_W", 40.0, 2.0),
		ElectricityVndPerKWh:  int64(getInt("HSCC_ELECTRICITY_VND_KWH", 3000, 100)),
	}
}

func normalizeSameSite(v string) string {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "none":
		return "None"
	case "lax":
		return "Lax"
	default:
		return "Strict"
	}
}

func dirExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.IsDir()
}

func getEnv(key, fallback string) string {
	if val := os.Getenv(key); val != "" {
		return val
	}
	return fallback
}

func getInt(key string, fallback, min int) int {
	v, err := strconv.Atoi(os.Getenv(key))
	if err != nil || v < min {
		return fallback
	}
	return v
}

func getBool(key string, fallback bool) bool {
	v, err := strconv.ParseBool(os.Getenv(key))
	if err != nil {
		return fallback
	}
	return v
}

func getFloat(key string, fallback, min float64) float64 {
	v, err := strconv.ParseFloat(os.Getenv(key), 64)
	if err != nil || v < min {
		return fallback
	}
	return v
}

func parseGitRepoURL(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	raw = strings.TrimSuffix(raw, ".git")

	// SSH format: git@github.com:OWNER/REPO
	if strings.HasPrefix(raw, "git@github.com:") {
		return strings.TrimPrefix(raw, "git@github.com:")
	}

	// HTTPS format: https://github.com/OWNER/REPO or http://...
	if idx := strings.Index(raw, "github.com/"); idx != -1 {
		return strings.TrimPrefix(raw[idx:], "github.com/")
	}

	return ""
}

func detectGitRepository() string {
	if repo := os.Getenv("GITHUB_REPOSITORY"); repo != "" {
		return strings.TrimSpace(repo)
	}

	// Try reading git config remote origin url via git CLI
	cmd := exec.Command("git", "config", "--get", "remote.origin.url")
	if out, err := cmd.Output(); err == nil {
		if repo := parseGitRepoURL(string(out)); repo != "" {
			return repo
		}
	}

	// Fallback to reading .git/config directly if git binary is absent
	if data, err := os.ReadFile(".git/config"); err == nil {
		lines := strings.Split(string(data), "\n")
		inRemoteOrigin := false
		for _, line := range lines {
			trimmed := strings.TrimSpace(line)
			if strings.HasPrefix(trimmed, "[remote \"origin\"]") {
				inRemoteOrigin = true
				continue
			} else if strings.HasPrefix(trimmed, "[") {
				inRemoteOrigin = false
			}
			if inRemoteOrigin && strings.HasPrefix(trimmed, "url =") {
				raw := strings.TrimSpace(strings.TrimPrefix(trimmed, "url ="))
				if repo := parseGitRepoURL(raw); repo != "" {
					return repo
				}
			}
		}
	}

	return "TranDucAnh3103/NodePilot"
}

func detectGitCommit() string {
	if commit := os.Getenv("HSCC_COMMIT"); commit != "" {
		return strings.TrimSpace(commit)
	}
	if GitCommit != "" && GitCommit != "01fb70c" && GitCommit != "c72974f" && GitCommit != "dev" {
		return GitCommit
	}
	// Try reading git rev-parse --short HEAD
	cmd := exec.Command("git", "rev-parse", "--short", "HEAD")
	if out, err := cmd.Output(); err == nil {
		c := strings.TrimSpace(string(out))
		if c != "" {
			return c
		}
	}
	// Fallback to reading .git/HEAD
	if headData, err := os.ReadFile(".git/HEAD"); err == nil {
		headStr := strings.TrimSpace(string(headData))
		if strings.HasPrefix(headStr, "ref: ") {
			refPath := filepath.Join(".git", strings.TrimPrefix(headStr, "ref: "))
			if refData, err := os.ReadFile(refPath); err == nil {
				h := strings.TrimSpace(string(refData))
				if len(h) >= 7 {
					return h[:7]
				}
			}
		} else if len(headStr) >= 7 {
			return headStr[:7]
		}
	}
	return "78559ae"
}
