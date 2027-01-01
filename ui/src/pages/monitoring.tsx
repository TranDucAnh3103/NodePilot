import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Alert,
  Badge,
  Button,
  Center,
  Group,
  Loader,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Tabs,
  Text,
  TextInput,
} from "@mantine/core";
import { Types } from "komodo_client";
import { InfoCard, Page, Section, StatBar } from "mogh_ui";
import {
  Container,
  Cpu,
  ExternalLink,
  HardDrive,
  ListTree,
  MemoryStick,
  Network,
  RefreshCcw,
  Search,
  Server,
  TriangleAlert,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import DockerResourceLink from "@/components/docker/link";
import { usePermissions, useRead, useSetTitle } from "@/lib/hooks";
import { ICONS } from "@/lib/icons";
import { fmtChartTime, historicalRefetchMs } from "@/lib/stat-charts";
import {
  bytesToMb,
  fmtBytes,
  parseIoPair,
  parsePercent,
  summarizeValues,
} from "@/lib/telemetry";
import { useStatsGranularity } from "@/resources/server/hooks";
import { GranularitySelect } from "@/resources/server/stats/charts";

const SERIES_COLORS = [
  "#1c7ed6", // blue
  "#e8590c", // orange
  "#0ca678", // teal
  "#be4bdb", // grape
  "#1098ad", // cyan
  "#7950f2", // violet
];

const TOOLTIP_STYLE = {
  contentStyle: {
    backgroundColor: "var(--mantine-color-body)",
    border: "1px solid var(--mantine-color-default-border)",
    borderRadius: "var(--mantine-radius-sm)",
    color: "var(--mantine-color-text)",
    fontSize: 12,
  },
  labelStyle: { color: "var(--mantine-color-dimmed)" },
};

function serverStateColor(state: Types.ServerState): string {
  switch (state) {
    case Types.ServerState.Ok:
      return "teal";
    case Types.ServerState.Disabled:
      return "gray";
    default:
      return "red";
  }
}

function serverStateLabel(state: Types.ServerState): string {
  switch (state) {
    case Types.ServerState.Ok:
      return "OK";
    case Types.ServerState.Disabled:
      return "DISABLED";
    default:
      return "NOT OK";
  }
}

function containerStateColor(state: Types.ContainerStateStatusEnum): string {
  switch (state) {
    case Types.ContainerStateStatusEnum.Running:
      return "teal";
    case Types.ContainerStateStatusEnum.Paused:
    case Types.ContainerStateStatusEnum.Restarting:
      return "yellow";
    case Types.ContainerStateStatusEnum.Exited:
    case Types.ContainerStateStatusEnum.Dead:
      return "red";
    default:
      return "gray";
  }
}

function shortLabel(text: string, max = 22): string {
  return text.length > max ? `${text.slice(0, max - 2)}..` : text;
}

export default function Monitoring() {
  useSetTitle("Monitoring");

  const [granularity] = useStatsGranularity();
  const [selectedServerId, setSelectedServerId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<string | null>("system");
  const [containerSearch, setContainerSearch] = useState("");
  const [processSearch, setProcessSearch] = useState("");

  const serversQuery = useRead(
    "ListServers",
    { limit: 0 },
    { refetchInterval: 15_000 },
  );
  const servers = useMemo(() => serversQuery.data ?? [], [serversQuery.data]);

  useEffect(() => {
    if (servers.length === 0) {
      setSelectedServerId(null);
      return;
    }
    if (
      !selectedServerId ||
      !servers.some((server) => server.id === selectedServerId)
    ) {
      const firstOk = servers.find(
        (server) => server.info.state === Types.ServerState.Ok,
      );
      setSelectedServerId((firstOk ?? servers[0]).id);
    }
  }, [servers, selectedServerId]);

  const selectedServer = useMemo(
    () => servers.find((server) => server.id === selectedServerId) ?? null,
    [servers, selectedServerId],
  );

  const isServerOk = selectedServer?.info.state === Types.ServerState.Ok;

  const { specific } = usePermissions({
    type: "Server",
    id: selectedServerId ?? "",
  });
  const canViewProcesses = specific.includes(
    Types.SpecificPermission.Processes,
  );

  const sysInfoQuery = useRead(
    "GetSystemInformation",
    { server: selectedServerId ?? "" },
    { enabled: Boolean(selectedServerId) && isServerOk },
  );

  const liveStatsQuery = useRead(
    "GetSystemStats",
    { server: selectedServerId ?? "" },
    {
      enabled: Boolean(selectedServerId) && isServerOk,
      refetchInterval: 10_000,
    },
  );

  const historicalQuery = useRead(
    "GetHistoricalServerStats",
    { server: selectedServerId ?? "", granularity },
    {
      enabled: Boolean(selectedServerId),
      refetchInterval: historicalRefetchMs(granularity),
    },
  );

  const containersQuery = useRead(
    "ListContainers",
    { server: selectedServerId ?? "" },
    {
      enabled: Boolean(selectedServerId) && isServerOk,
      refetchInterval: 15_000,
    },
  );

  const processesQuery = useRead(
    "ListSystemProcesses",
    { server: selectedServerId ?? "" },
    {
      enabled:
        Boolean(selectedServerId) &&
        isServerOk &&
        canViewProcesses &&
        activeTab === "processes",
      refetchInterval: 15_000,
    },
  );

  const sysInfo = sysInfoQuery.data;
  const liveStats = liveStatsQuery.data;

  const diskTotals = useMemo(() => {
    const disks = liveStats?.disks ?? [];
    let used = 0;
    let total = 0;
    for (const d of disks) {
      used += d.used_gb;
      total += d.total_gb;
    }
    return { used, total, pct: total > 0 ? (used / total) * 100 : 0 };
  }, [liveStats]);

  const memPct =
    liveStats && liveStats.mem_total_gb > 0
      ? (liveStats.mem_used_gb / liveStats.mem_total_gb) * 100
      : 0;

  const chartPoints = useMemo(() => {
    const raw = historicalQuery.data?.stats ?? [];
    return [...raw].reverse().map((rec) => {
      const diskPct =
        rec.disk_total_gb > 0
          ? (rec.disk_used_gb / rec.disk_total_gb) * 100
          : 0;
      return {
        ts: rec.ts,
        cpu: rec.cpu_perc ?? 0,
        la1: rec.load_average?.one ?? 0,
        la5: rec.load_average?.five ?? 0,
        la15: rec.load_average?.fifteen ?? 0,
        memUsed: rec.mem_used_gb ?? 0,
        memCache: rec.mem_buff_cache_gb ?? 0,
        memZfsArc: rec.mem_zfs_arc_gb ?? 0,
        swapUsed: rec.swap_used_gb ?? 0,
        netIn: rec.network_ingress_bytes ?? 0,
        netOut: rec.network_egress_bytes ?? 0,
        diskPct,
      };
    });
  }, [historicalQuery.data]);

  const spanMs = useMemo(() => {
    if (chartPoints.length < 2) return 0;
    return chartPoints[chartPoints.length - 1].ts - chartPoints[0].ts;
  }, [chartPoints]);

  const cpuSummary = useMemo(
    () => summarizeValues(chartPoints.map((p) => p.cpu)),
    [chartPoints],
  );
  const hasZfsArc = useMemo(
    () => chartPoints.some((p) => p.memZfsArc > 0),
    [chartPoints],
  );
  const hasSwap = useMemo(
    () =>
      chartPoints.some((p) => p.swapUsed > 0) ||
      (liveStats?.swap_total_gb ?? 0) > 0,
    [chartPoints, liveStats],
  );

  const diskChartData = useMemo(() => {
    return (liveStats?.disks ?? []).map((disk) => {
      const mountStr = String(disk.mount);
      const free = Math.max(0, disk.total_gb - disk.used_gb);
      const pct = disk.total_gb > 0 ? (disk.used_gb / disk.total_gb) * 100 : 0;
      return {
        mount: mountStr,
        label: shortLabel(mountStr, 20),
        fs: disk.file_system,
        usedGb: Number(disk.used_gb.toFixed(2)),
        freeGb: Number(free.toFixed(2)),
        totalGb: Number(disk.total_gb.toFixed(2)),
        pct,
      };
    });
  }, [liveStats]);

  const containerRows = useMemo(() => {
    const query = containerSearch.trim().toLowerCase();
    return (containersQuery.data ?? [])
      .map((c) => {
        const memPair = parseIoPair(c.stats?.mem_usage);
        return {
          ...c,
          cpuNum: parsePercent(c.stats?.cpu_perc),
          memPctNum: parsePercent(c.stats?.mem_perc),
          memMb: Number(bytesToMb(memPair.left).toFixed(1)),
          hasStats: Boolean(c.stats),
        };
      })
      .filter((c) => {
        if (!query) return true;
        return (
          c.name.toLowerCase().includes(query) ||
          (c.image ?? "").toLowerCase().includes(query)
        );
      });
  }, [containersQuery.data, containerSearch]);

  const topContainersByMem = useMemo(() => {
    return containerRows
      .filter((c) => c.hasStats)
      .slice()
      .sort((a, b) => b.memMb - a.memMb)
      .slice(0, 10)
      .map((c) => ({
        name: shortLabel(c.name),
        fullName: c.name,
        value: c.memMb,
      }));
  }, [containerRows]);

  const topContainersByCpu = useMemo(() => {
    return containerRows
      .filter((c) => c.hasStats)
      .slice()
      .sort((a, b) => b.cpuNum - a.cpuNum)
      .slice(0, 10)
      .map((c) => ({
        name: shortLabel(c.name),
        fullName: c.name,
        value: Number(c.cpuNum.toFixed(2)),
      }));
  }, [containerRows]);

  const processRows = useMemo(() => {
    const query = processSearch.trim().toLowerCase();
    return (processesQuery.data ?? []).filter((p) => {
      if (!query) return true;
      return (
        p.name.toLowerCase().includes(query) ||
        (p.exe ?? "").toLowerCase().includes(query)
      );
    });
  }, [processesQuery.data, processSearch]);

  const topProcessesByMem = useMemo(() => {
    return processRows
      .slice()
      .sort((a, b) => b.mem_mb - a.mem_mb)
      .slice(0, 10)
      .map((p) => ({
        name: shortLabel(p.name),
        fullName: p.name,
        value: Number(p.mem_mb.toFixed(1)),
      }));
  }, [processRows]);

  const topProcessesByCpu = useMemo(() => {
    return processRows
      .slice()
      .sort((a, b) => b.cpu_perc - a.cpu_perc)
      .slice(0, 10)
      .map((p) => ({
        name: shortLabel(p.name),
        fullName: p.name,
        value: Number(p.cpu_perc.toFixed(2)),
      }));
  }, [processRows]);

  const isRefreshing =
    serversQuery.isFetching ||
    liveStatsQuery.isFetching ||
    historicalQuery.isFetching ||
    containersQuery.isFetching ||
    processesQuery.isFetching;

  const handleRefresh = () => {
    void serversQuery.refetch();
    if (selectedServerId) {
      void historicalQuery.refetch();
      if (isServerOk) {
        void sysInfoQuery.refetch();
        void liveStatsQuery.refetch();
        void containersQuery.refetch();
        if (canViewProcesses && activeTab === "processes") {
          void processesQuery.refetch();
        }
      }
    }
  };

  const formatTimeTick = (value: unknown) =>
    fmtChartTime(Number(value), spanMs);

  const formatTimeLabel = (label: unknown) =>
    new Date(Number(label)).toLocaleString();

  return (
    <Page
      title="Monitoring"
      icon={ICONS.Monitoring}
      description="Unified host, storage, container & process telemetry."
      mb="10vh"
    >
      <Stack gap="lg">
        {/* Control Bar */}
        <Group justify="space-between" wrap="wrap" gap="sm">
          <Group wrap="wrap" gap="sm">
            <Select
              aria-label="Select server"
              placeholder="No servers"
              value={selectedServerId}
              onChange={setSelectedServerId}
              data={servers.map((server) => ({
                value: server.id,
                label: `${server.name} (${serverStateLabel(server.info.state)})`,
              }))}
              disabled={servers.length === 0}
              w={{ base: "100%", xs: 240 }}
            />
            <GranularitySelect />
          </Group>

          <Group wrap="wrap" gap="sm">
            <Button
              variant="default"
              leftSection={<RefreshCcw size="1rem" />}
              loading={isRefreshing}
              onClick={handleRefresh}
            >
              Refresh
            </Button>
            {selectedServerId && (
              <Button
                component={Link}
                to={`/servers/${selectedServerId}`}
                variant="default"
                rightSection={<ExternalLink size="0.9rem" />}
              >
                Open Server
              </Button>
            )}
          </Group>
        </Group>

        {serversQuery.isPending && (
          <Center py="xl">
            <Stack align="center" gap="xs">
              <Loader />
              <Text c="dimmed" size="sm">
                Loading servers...
              </Text>
            </Stack>
          </Center>
        )}

        {serversQuery.isError && (
          <Alert
            color="red"
            icon={<TriangleAlert size="1.1rem" />}
            title="Unable to load servers"
          >
            <Stack gap="sm" align="flex-start">
              <Text size="sm">
                {serversQuery.error instanceof Error
                  ? serversQuery.error.message
                  : "Unexpected error querying NodePilot Core."}
              </Text>
              <Button
                size="xs"
                variant="default"
                onClick={() => void serversQuery.refetch()}
              >
                Retry
              </Button>
            </Stack>
          </Alert>
        )}

        {!serversQuery.isPending &&
          !serversQuery.isError &&
          servers.length === 0 && (
            <Paper withBorder p="lg" radius="md">
              <Stack gap="sm" align="flex-start">
                <Text fw={600}>No servers connected yet</Text>
                <Text size="sm" c="dimmed">
                  Add a server running NodePilot Periphery to start collecting
                  host, storage, container, and process telemetry.
                </Text>
                <Button component={Link} to="/servers" variant="default">
                  Manage Servers
                </Button>
              </Stack>
            </Paper>
          )}

        {selectedServer && (
          <Stack gap="lg">
            {!isServerOk && (
              <Alert
                color={
                  selectedServer.info.state === Types.ServerState.Disabled
                    ? "gray"
                    : "yellow"
                }
                icon={<TriangleAlert size="1.1rem" />}
                title={
                  selectedServer.info.state === Types.ServerState.Disabled
                    ? `Server "${selectedServer.name}" is disabled`
                    : `Server "${selectedServer.name}" is not currently reachable`
                }
              >
                <Text size="sm">
                  Live host, container, and process metrics are paused until
                  Periphery reconnects. Historical records stored in the
                  database remain available below.
                </Text>
              </Alert>
            )}

            {/* Summary Strip */}
            <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="md">
              <InfoCard
                title="Host & Hardware"
                info={<Server size="1.2rem" />}
              >
                <Stack gap={6}>
                  <Group justify="space-between" wrap="nowrap">
                    <Text fw={600} truncate>
                      {sysInfo?.host_name || selectedServer.name}
                    </Text>
                    <Badge
                      size="sm"
                      variant="light"
                      color={serverStateColor(selectedServer.info.state)}
                    >
                      {serverStateLabel(selectedServer.info.state)}
                    </Badge>
                  </Group>
                  <Text size="xs" c="dimmed" truncate>
                    {sysInfo?.os || "OS unknown"}
                    {sysInfo?.kernel ? ` · ${sysInfo.kernel}` : ""}
                  </Text>
                  <Text size="xs" c="dimmed" truncate>
                    {sysInfo?.cpu_brand || "CPU info unavailable"}
                  </Text>
                  <Text
                    size="xs"
                    c="dimmed"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {sysInfo?.logical_core_count
                      ? `${sysInfo.logical_core_count} logical`
                      : "—"}
                    {sysInfo?.core_count
                      ? ` / ${sysInfo.core_count} physical cores`
                      : ""}
                    {sysInfo?.cpu_arch ? ` · ${sysInfo.cpu_arch}` : ""}
                  </Text>
                </Stack>
              </InfoCard>

              <StatBar
                title="CPU & Load"
                icon={<Cpu size="1.2rem" />}
                description={
                  <Text
                    size="xs"
                    c="dimmed"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    Load:{" "}
                    {liveStats?.load_average
                      ? `${liveStats.load_average.one.toFixed(2)} / ${liveStats.load_average.five.toFixed(2)} / ${liveStats.load_average.fifteen.toFixed(2)}`
                      : "—"}
                  </Text>
                }
                percentage={liveStats?.cpu_perc}
                warning={70}
                critical={90}
              />

              <StatBar
                title="Memory & Swap"
                icon={<MemoryStick size="1.2rem" />}
                description={
                  <Text
                    size="xs"
                    c="dimmed"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {liveStats
                      ? `${liveStats.mem_used_gb.toFixed(2)} / ${liveStats.mem_total_gb.toFixed(2)} GB`
                      : "Waiting for sample"}
                    {liveStats && (liveStats.mem_buff_cache_gb ?? 0) > 0
                      ? ` · Cache ${(liveStats.mem_buff_cache_gb ?? 0).toFixed(1)} GB`
                      : ""}
                    {liveStats && (liveStats.swap_total_gb ?? 0) > 0
                      ? ` · Swap ${(liveStats.swap_used_gb ?? 0).toFixed(1)}/${(liveStats.swap_total_gb ?? 0).toFixed(1)} GB`
                      : ""}
                  </Text>
                }
                percentage={liveStats ? memPct : undefined}
                warning={75}
                critical={90}
              />

              <StatBar
                title="Storage & Network"
                icon={<HardDrive size="1.2rem" />}
                description={
                  <Text
                    size="xs"
                    c="dimmed"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {liveStats
                      ? `${diskTotals.used.toFixed(1)} / ${diskTotals.total.toFixed(1)} GB · RX ${fmtBytes(liveStats.network_ingress_bytes ?? 0)} · TX ${fmtBytes(liveStats.network_egress_bytes ?? 0)}`
                      : "Waiting for sample"}
                  </Text>
                }
                percentage={liveStats ? diskTotals.pct : undefined}
                warning={75}
                critical={90}
              />
            </SimpleGrid>

            {/* Telemetry Tabs */}
            <Tabs value={activeTab} onChange={setActiveTab} keepMounted={false}>
              <Tabs.List mb="md">
                <Tabs.Tab
                  value="system"
                  leftSection={<ICONS.Monitoring size="1rem" />}
                >
                  System Charts
                </Tabs.Tab>
                <Tabs.Tab
                  value="containers"
                  leftSection={<Container size="1rem" />}
                >
                  Containers ({containerRows.length})
                </Tabs.Tab>
                <Tabs.Tab
                  value="processes"
                  leftSection={<ListTree size="1rem" />}
                >
                  Processes
                </Tabs.Tab>
              </Tabs.List>

              {/* TAB 1: SYSTEM CHARTS */}
              <Tabs.Panel value="system">
                <Stack gap="lg">
                  {historicalQuery.isPending ? (
                    <Center py="xl">
                      <Loader size="sm" />
                    </Center>
                  ) : historicalQuery.isError ? (
                    <Alert
                      color="red"
                      icon={<TriangleAlert size="1.1rem" />}
                      title="Failed to load historical stats"
                    >
                      <Text size="sm">
                        {historicalQuery.error instanceof Error
                          ? historicalQuery.error.message
                          : "Unexpected error loading historical metrics."}
                      </Text>
                    </Alert>
                  ) : chartPoints.length === 0 ? (
                    <Paper withBorder p="md" radius="md">
                      <Text size="sm" c="dimmed">
                        No historical samples recorded for this granularity yet.
                        NodePilot stores server metrics continuously in MongoDB
                        while Periphery is connected.
                      </Text>
                    </Paper>
                  ) : (
                    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
                      {/* CPU Usage */}
                      <Paper withBorder p="md" radius="md">
                        <Stack gap="xs">
                          <Group justify="space-between" wrap="wrap" gap="xs">
                            <Group gap="xs">
                              <Cpu size="1rem" />
                              <Text fw={600} size="sm">
                                CPU Utilization (%)
                              </Text>
                            </Group>
                            {cpuSummary && (
                              <Text
                                size="xs"
                                c="dimmed"
                                style={{ fontVariantNumeric: "tabular-nums" }}
                              >
                                min {cpuSummary.min.toFixed(1)}% · avg{" "}
                                {cpuSummary.avg.toFixed(1)}% · peak{" "}
                                {cpuSummary.max.toFixed(1)}%
                              </Text>
                            )}
                          </Group>
                          <ResponsiveContainer width="100%" height={240}>
                            <AreaChart data={chartPoints}>
                              <CartesianGrid
                                strokeDasharray="3 3"
                                opacity={0.2}
                              />
                              <XAxis
                                dataKey="ts"
                                type="number"
                                domain={["dataMin", "dataMax"]}
                                tickFormatter={formatTimeTick}
                                fontSize={11}
                              />
                              <YAxis
                                domain={[0, 100]}
                                unit="%"
                                fontSize={11}
                                width={44}
                              />
                              <Tooltip
                                {...TOOLTIP_STYLE}
                                labelFormatter={formatTimeLabel}
                                formatter={(v) => `${Number(v).toFixed(1)}%`}
                              />
                              <Legend />
                              <Area
                                type="monotone"
                                dataKey="cpu"
                                name="CPU %"
                                stroke={SERIES_COLORS[0]}
                                fill={SERIES_COLORS[0]}
                                fillOpacity={0.18}
                                isAnimationActive={false}
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        </Stack>
                      </Paper>

                      {/* Load Average */}
                      <Paper withBorder p="md" radius="md">
                        <Stack gap="xs">
                          <Group justify="space-between" wrap="wrap" gap="xs">
                            <Group gap="xs">
                              <ICONS.LoadAvg size="1rem" />
                              <Text fw={600} size="sm">
                                Load Average (1m / 5m / 15m)
                              </Text>
                            </Group>
                            {sysInfo?.logical_core_count && (
                              <Text
                                size="xs"
                                c="dimmed"
                                style={{ fontVariantNumeric: "tabular-nums" }}
                              >
                                Capacity: {sysInfo.logical_core_count} threads
                              </Text>
                            )}
                          </Group>
                          <ResponsiveContainer width="100%" height={240}>
                            <LineChart data={chartPoints}>
                              <CartesianGrid
                                strokeDasharray="3 3"
                                opacity={0.2}
                              />
                              <XAxis
                                dataKey="ts"
                                type="number"
                                domain={["dataMin", "dataMax"]}
                                tickFormatter={formatTimeTick}
                                fontSize={11}
                              />
                              <YAxis fontSize={11} width={44} />
                              <Tooltip
                                {...TOOLTIP_STYLE}
                                labelFormatter={formatTimeLabel}
                                formatter={(v) => Number(v).toFixed(2)}
                              />
                              <Legend />
                              {sysInfo?.logical_core_count && (
                                <ReferenceLine
                                  y={sysInfo.logical_core_count}
                                  stroke="var(--mantine-color-red-6)"
                                  strokeDasharray="4 4"
                                  label={{
                                    value: `${sysInfo.logical_core_count}c`,
                                    position: "insideTopRight",
                                    fontSize: 10,
                                    fill: "var(--mantine-color-dimmed)",
                                  }}
                                />
                              )}
                              <Line
                                type="monotone"
                                dataKey="la1"
                                name="1m"
                                stroke={SERIES_COLORS[0]}
                                dot={false}
                                isAnimationActive={false}
                              />
                              <Line
                                type="monotone"
                                dataKey="la5"
                                name="5m"
                                stroke={SERIES_COLORS[1]}
                                dot={false}
                                isAnimationActive={false}
                              />
                              <Line
                                type="monotone"
                                dataKey="la15"
                                name="15m"
                                stroke={SERIES_COLORS[2]}
                                dot={false}
                                isAnimationActive={false}
                              />
                            </LineChart>
                          </ResponsiveContainer>
                        </Stack>
                      </Paper>

                      {/* Memory Composition */}
                      <Paper withBorder p="md" radius="md">
                        <Stack gap="xs">
                          <Group gap="xs">
                            <MemoryStick size="1rem" />
                            <Text fw={600} size="sm">
                              Memory Composition (GB)
                            </Text>
                          </Group>
                          <ResponsiveContainer width="100%" height={240}>
                            <AreaChart data={chartPoints}>
                              <CartesianGrid
                                strokeDasharray="3 3"
                                opacity={0.2}
                              />
                              <XAxis
                                dataKey="ts"
                                type="number"
                                domain={["dataMin", "dataMax"]}
                                tickFormatter={formatTimeTick}
                                fontSize={11}
                              />
                              <YAxis
                                unit=" GB"
                                fontSize={11}
                                width={56}
                                domain={[
                                  0,
                                  liveStats?.mem_total_gb
                                    ? Math.ceil(liveStats.mem_total_gb)
                                    : "auto",
                                ]}
                              />
                              <Tooltip
                                {...TOOLTIP_STYLE}
                                labelFormatter={formatTimeLabel}
                                formatter={(v) => `${Number(v).toFixed(2)} GB`}
                              />
                              <Legend />
                              <Area
                                type="monotone"
                                dataKey="memUsed"
                                name="Active Used"
                                stackId="mem"
                                stroke={SERIES_COLORS[2]}
                                fill={SERIES_COLORS[2]}
                                fillOpacity={0.24}
                                isAnimationActive={false}
                              />
                              <Area
                                type="monotone"
                                dataKey="memCache"
                                name="Buff / Cache"
                                stackId="mem"
                                stroke={SERIES_COLORS[4]}
                                fill={SERIES_COLORS[4]}
                                fillOpacity={0.18}
                                isAnimationActive={false}
                              />
                              {hasZfsArc && (
                                <Area
                                  type="monotone"
                                  dataKey="memZfsArc"
                                  name="ZFS ARC"
                                  stackId="mem"
                                  stroke={SERIES_COLORS[5]}
                                  fill={SERIES_COLORS[5]}
                                  fillOpacity={0.2}
                                  isAnimationActive={false}
                                />
                              )}
                              {hasSwap && (
                                <Area
                                  type="monotone"
                                  dataKey="swapUsed"
                                  name="Swap Used"
                                  stroke={SERIES_COLORS[1]}
                                  fill="transparent"
                                  strokeDasharray="4 2"
                                  isAnimationActive={false}
                                />
                              )}
                            </AreaChart>
                          </ResponsiveContainer>
                        </Stack>
                      </Paper>

                      {/* Network Throughput */}
                      <Paper withBorder p="md" radius="md">
                        <Stack gap="xs">
                          <Group gap="xs">
                            <Network size="1rem" />
                            <Text fw={600} size="sm">
                              Network Traffic (Ingress vs Egress)
                            </Text>
                          </Group>
                          <ResponsiveContainer width="100%" height={240}>
                            <AreaChart data={chartPoints}>
                              <CartesianGrid
                                strokeDasharray="3 3"
                                opacity={0.2}
                              />
                              <XAxis
                                dataKey="ts"
                                type="number"
                                domain={["dataMin", "dataMax"]}
                                tickFormatter={formatTimeTick}
                                fontSize={11}
                              />
                              <YAxis
                                tickFormatter={(v) => fmtBytes(Number(v))}
                                fontSize={11}
                                width={72}
                              />
                              <Tooltip
                                {...TOOLTIP_STYLE}
                                labelFormatter={formatTimeLabel}
                                formatter={(v) => fmtBytes(Number(v))}
                              />
                              <Legend />
                              <Area
                                type="monotone"
                                dataKey="netIn"
                                name="Ingress (RX)"
                                stroke={SERIES_COLORS[0]}
                                fill={SERIES_COLORS[0]}
                                fillOpacity={0.18}
                                isAnimationActive={false}
                              />
                              <Area
                                type="monotone"
                                dataKey="netOut"
                                name="Egress (TX)"
                                stroke={SERIES_COLORS[4]}
                                fill={SERIES_COLORS[4]}
                                fillOpacity={0.12}
                                isAnimationActive={false}
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        </Stack>
                      </Paper>

                      {/* Disk Usage History */}
                      <Paper withBorder p="md" radius="md">
                        <Stack gap="xs">
                          <Group gap="xs">
                            <HardDrive size="1rem" />
                            <Text fw={600} size="sm">
                              Storage Utilization (%)
                            </Text>
                          </Group>
                          <ResponsiveContainer width="100%" height={240}>
                            <AreaChart data={chartPoints}>
                              <CartesianGrid
                                strokeDasharray="3 3"
                                opacity={0.2}
                              />
                              <XAxis
                                dataKey="ts"
                                type="number"
                                domain={["dataMin", "dataMax"]}
                                tickFormatter={formatTimeTick}
                                fontSize={11}
                              />
                              <YAxis
                                domain={[0, 100]}
                                unit="%"
                                fontSize={11}
                                width={44}
                              />
                              <Tooltip
                                {...TOOLTIP_STYLE}
                                labelFormatter={formatTimeLabel}
                                formatter={(v) => `${Number(v).toFixed(1)}%`}
                              />
                              <Legend />
                              <Area
                                type="monotone"
                                dataKey="diskPct"
                                name="Disk Used %"
                                stroke={SERIES_COLORS[3]}
                                fill={SERIES_COLORS[3]}
                                fillOpacity={0.18}
                                isAnimationActive={false}
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        </Stack>
                      </Paper>

                      {/* Disk Mounts Breakdown */}
                      <Paper withBorder p="md" radius="md">
                        <Stack gap="xs">
                          <Group gap="xs">
                            <HardDrive size="1rem" />
                            <Text fw={600} size="sm">
                              Disk Mounts Breakdown (GB)
                            </Text>
                          </Group>
                          {diskChartData.length === 0 ? (
                            <Text size="sm" c="dimmed" py="md">
                              No disk mount metrics reported yet.
                            </Text>
                          ) : (
                            <ResponsiveContainer
                              width="100%"
                              height={Math.max(200, diskChartData.length * 40)}
                            >
                              <BarChart
                                data={diskChartData}
                                layout="vertical"
                                margin={{ left: 16, right: 20 }}
                              >
                                <CartesianGrid
                                  strokeDasharray="3 3"
                                  opacity={0.2}
                                />
                                <XAxis
                                  type="number"
                                  unit=" GB"
                                  fontSize={11}
                                />
                                <YAxis
                                  type="category"
                                  dataKey="label"
                                  width={120}
                                  fontSize={11}
                                />
                                <Tooltip
                                  contentStyle={TOOLTIP_STYLE.contentStyle}
                                  labelFormatter={(_, payload) =>
                                    String(payload?.[0]?.payload?.mount ?? "")
                                  }
                                  formatter={(v) =>
                                    `${Number(v).toFixed(2)} GB`
                                  }
                                />
                                <Legend />
                                <Bar
                                  dataKey="usedGb"
                                  name="Used"
                                  stackId="disk"
                                  fill={SERIES_COLORS[1]}
                                  isAnimationActive={false}
                                />
                                <Bar
                                  dataKey="freeGb"
                                  name="Free"
                                  stackId="disk"
                                  fill={SERIES_COLORS[2]}
                                  fillOpacity={0.35}
                                  radius={[0, 4, 4, 0]}
                                  isAnimationActive={false}
                                />
                              </BarChart>
                            </ResponsiveContainer>
                          )}
                        </Stack>
                      </Paper>
                    </SimpleGrid>
                  )}

                  {diskChartData.length > 0 && (
                    <Section
                      title="Mounted Filesystems"
                      icon={<HardDrive size="1.2rem" />}
                    >
                      <Table.ScrollContainer minWidth={560}>
                        <Table striped highlightOnHover withTableBorder>
                          <Table.Thead>
                            <Table.Tr>
                              <Table.Th>Mount</Table.Th>
                              <Table.Th>Filesystem</Table.Th>
                              <Table.Th ta="right">Used</Table.Th>
                              <Table.Th ta="right">Total</Table.Th>
                              <Table.Th ta="right">Usage</Table.Th>
                            </Table.Tr>
                          </Table.Thead>
                          <Table.Tbody>
                            {diskChartData.map((d) => (
                              <Table.Tr key={d.mount}>
                                <Table.Td fw={500}>{d.mount}</Table.Td>
                                <Table.Td>
                                  <Text size="xs" c="dimmed">
                                    {d.fs}
                                  </Text>
                                </Table.Td>
                                <Table.Td
                                  ta="right"
                                  style={{ fontVariantNumeric: "tabular-nums" }}
                                >
                                  {d.usedGb.toFixed(2)} GB
                                </Table.Td>
                                <Table.Td
                                  ta="right"
                                  style={{ fontVariantNumeric: "tabular-nums" }}
                                >
                                  {d.totalGb.toFixed(2)} GB
                                </Table.Td>
                                <Table.Td
                                  ta="right"
                                  style={{ fontVariantNumeric: "tabular-nums" }}
                                >
                                  {d.pct.toFixed(1)}%
                                </Table.Td>
                              </Table.Tr>
                            ))}
                          </Table.Tbody>
                        </Table>
                      </Table.ScrollContainer>
                    </Section>
                  )}
                </Stack>
              </Tabs.Panel>

              {/* TAB 2: CONTAINERS */}
              <Tabs.Panel value="containers">
                <Stack gap="lg">
                  <TextInput
                    aria-label="Filter containers"
                    placeholder="Filter containers by name or image..."
                    leftSection={<Search size="1rem" />}
                    value={containerSearch}
                    onChange={(e) => setContainerSearch(e.currentTarget.value)}
                    maw={360}
                  />

                  {containersQuery.isPending && isServerOk ? (
                    <Center py="xl">
                      <Loader size="sm" />
                    </Center>
                  ) : containersQuery.isError ? (
                    <Alert
                      color="red"
                      icon={<TriangleAlert size="1.1rem" />}
                      title="Failed to load containers"
                    >
                      <Text size="sm">
                        {containersQuery.error instanceof Error
                          ? containersQuery.error.message
                          : "Unexpected error listing Docker containers."}
                      </Text>
                    </Alert>
                  ) : containerRows.length === 0 ? (
                    <Paper withBorder p="md" radius="md">
                      <Text size="sm" c="dimmed">
                        {containerSearch
                          ? "No containers match your filter."
                          : "No containers reported by Periphery on this server."}
                      </Text>
                    </Paper>
                  ) : (
                    <>
                      {topContainersByMem.length > 0 && (
                        <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
                          <Paper withBorder p="md" radius="md">
                            <Text fw={600} size="sm" mb="xs">
                              Top Containers by Memory (MiB)
                            </Text>
                            <ResponsiveContainer
                              width="100%"
                              height={Math.max(
                                200,
                                topContainersByMem.length * 32,
                              )}
                            >
                              <BarChart
                                data={topContainersByMem}
                                layout="vertical"
                                margin={{ left: 16, right: 24 }}
                              >
                                <CartesianGrid
                                  strokeDasharray="3 3"
                                  opacity={0.2}
                                />
                                <XAxis
                                  type="number"
                                  unit=" MiB"
                                  fontSize={11}
                                />
                                <YAxis
                                  type="category"
                                  dataKey="name"
                                  width={150}
                                  fontSize={11}
                                />
                                <Tooltip
                                  contentStyle={TOOLTIP_STYLE.contentStyle}
                                  labelFormatter={(_, payload) =>
                                    String(
                                      payload?.[0]?.payload?.fullName ?? "",
                                    )
                                  }
                                  formatter={(v) =>
                                    `${Number(v).toFixed(1)} MiB`
                                  }
                                />
                                <Bar
                                  dataKey="value"
                                  name="Memory"
                                  fill={SERIES_COLORS[0]}
                                  radius={[0, 4, 4, 0]}
                                  isAnimationActive={false}
                                />
                              </BarChart>
                            </ResponsiveContainer>
                          </Paper>

                          <Paper withBorder p="md" radius="md">
                            <Text fw={600} size="sm" mb="xs">
                              Top Containers by CPU (%)
                            </Text>
                            <ResponsiveContainer
                              width="100%"
                              height={Math.max(
                                200,
                                topContainersByCpu.length * 32,
                              )}
                            >
                              <BarChart
                                data={topContainersByCpu}
                                layout="vertical"
                                margin={{ left: 16, right: 24 }}
                              >
                                <CartesianGrid
                                  strokeDasharray="3 3"
                                  opacity={0.2}
                                />
                                <XAxis type="number" unit="%" fontSize={11} />
                                <YAxis
                                  type="category"
                                  dataKey="name"
                                  width={150}
                                  fontSize={11}
                                />
                                <Tooltip
                                  contentStyle={TOOLTIP_STYLE.contentStyle}
                                  labelFormatter={(_, payload) =>
                                    String(
                                      payload?.[0]?.payload?.fullName ?? "",
                                    )
                                  }
                                  formatter={(v) => `${Number(v).toFixed(2)}%`}
                                />
                                <Bar
                                  dataKey="value"
                                  name="CPU"
                                  fill={SERIES_COLORS[2]}
                                  radius={[0, 4, 4, 0]}
                                  isAnimationActive={false}
                                />
                              </BarChart>
                            </ResponsiveContainer>
                          </Paper>
                        </SimpleGrid>
                      )}

                      <Table.ScrollContainer minWidth={780}>
                        <Table striped highlightOnHover withTableBorder>
                          <Table.Thead>
                            <Table.Tr>
                              <Table.Th>Container</Table.Th>
                              <Table.Th>Image</Table.Th>
                              <Table.Th>State</Table.Th>
                              <Table.Th ta="right">CPU</Table.Th>
                              <Table.Th ta="right">Memory</Table.Th>
                              <Table.Th ta="right">Net I/O</Table.Th>
                              <Table.Th ta="right">Block I/O</Table.Th>
                              <Table.Th ta="right">PIDs</Table.Th>
                            </Table.Tr>
                          </Table.Thead>
                          <Table.Tbody>
                            {containerRows.map((c) => (
                              <Table.Tr key={c.id || c.name}>
                                <Table.Td fw={500}>
                                  <DockerResourceLink
                                    type="Container"
                                    serverId={selectedServer.id}
                                    name={c.name}
                                  />
                                </Table.Td>
                                <Table.Td>
                                  <Text size="xs" c="dimmed" truncate maw={220}>
                                    {c.image || "—"}
                                  </Text>
                                </Table.Td>
                                <Table.Td>
                                  <Badge
                                    size="sm"
                                    variant="light"
                                    color={containerStateColor(c.state)}
                                  >
                                    {c.state}
                                  </Badge>
                                </Table.Td>
                                <Table.Td
                                  ta="right"
                                  style={{ fontVariantNumeric: "tabular-nums" }}
                                >
                                  {c.stats?.cpu_perc || "—"}
                                </Table.Td>
                                <Table.Td
                                  ta="right"
                                  style={{ fontVariantNumeric: "tabular-nums" }}
                                >
                                  {c.stats
                                    ? `${c.stats.mem_perc} (${c.stats.mem_usage})`
                                    : "—"}
                                </Table.Td>
                                <Table.Td
                                  ta="right"
                                  style={{ fontVariantNumeric: "tabular-nums" }}
                                >
                                  {c.stats?.net_io || "—"}
                                </Table.Td>
                                <Table.Td
                                  ta="right"
                                  style={{ fontVariantNumeric: "tabular-nums" }}
                                >
                                  {c.stats?.block_io || "—"}
                                </Table.Td>
                                <Table.Td
                                  ta="right"
                                  style={{ fontVariantNumeric: "tabular-nums" }}
                                >
                                  {c.stats?.pids || "—"}
                                </Table.Td>
                              </Table.Tr>
                            ))}
                          </Table.Tbody>
                        </Table>
                      </Table.ScrollContainer>
                    </>
                  )}
                </Stack>
              </Tabs.Panel>

              {/* TAB 3: PROCESSES */}
              <Tabs.Panel value="processes">
                {!canViewProcesses ? (
                  <Alert
                    color="yellow"
                    icon={<TriangleAlert size="1.1rem" />}
                    title="Processes permission required"
                  >
                    <Text size="sm">
                      Your account does not have the Processes permission on{" "}
                      <b>{selectedServer.name}</b>. Ask an administrator to
                      grant it in Permissions settings.
                    </Text>
                  </Alert>
                ) : (
                  <Stack gap="lg">
                    <TextInput
                      aria-label="Filter processes"
                      placeholder="Filter processes by name or executable..."
                      leftSection={<Search size="1rem" />}
                      value={processSearch}
                      onChange={(e) => setProcessSearch(e.currentTarget.value)}
                      maw={360}
                    />

                    {processesQuery.isPending && isServerOk ? (
                      <Center py="xl">
                        <Loader size="sm" />
                      </Center>
                    ) : processesQuery.isError ? (
                      <Alert
                        color="red"
                        icon={<TriangleAlert size="1.1rem" />}
                        title="Failed to load processes"
                      >
                        <Text size="sm">
                          {processesQuery.error instanceof Error
                            ? processesQuery.error.message
                            : "Unexpected error listing host processes."}
                        </Text>
                      </Alert>
                    ) : processRows.length === 0 ? (
                      <Paper withBorder p="md" radius="md">
                        <Text size="sm" c="dimmed">
                          {processSearch
                            ? "No processes match your filter."
                            : "No processes reported by Periphery."}
                        </Text>
                      </Paper>
                    ) : (
                      <>
                        <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
                          <Paper withBorder p="md" radius="md">
                            <Text fw={600} size="sm" mb="xs">
                              Top Processes by Memory (MB)
                            </Text>
                            <ResponsiveContainer
                              width="100%"
                              height={Math.max(
                                200,
                                topProcessesByMem.length * 32,
                              )}
                            >
                              <BarChart
                                data={topProcessesByMem}
                                layout="vertical"
                                margin={{ left: 16, right: 24 }}
                              >
                                <CartesianGrid
                                  strokeDasharray="3 3"
                                  opacity={0.2}
                                />
                                <XAxis type="number" unit=" MB" fontSize={11} />
                                <YAxis
                                  type="category"
                                  dataKey="name"
                                  width={150}
                                  fontSize={11}
                                />
                                <Tooltip
                                  contentStyle={TOOLTIP_STYLE.contentStyle}
                                  labelFormatter={(_, payload) =>
                                    String(
                                      payload?.[0]?.payload?.fullName ?? "",
                                    )
                                  }
                                  formatter={(v) =>
                                    `${Number(v).toFixed(1)} MB`
                                  }
                                />
                                <Bar
                                  dataKey="value"
                                  name="Memory"
                                  fill={SERIES_COLORS[5]}
                                  radius={[0, 4, 4, 0]}
                                  isAnimationActive={false}
                                />
                              </BarChart>
                            </ResponsiveContainer>
                          </Paper>

                          <Paper withBorder p="md" radius="md">
                            <Text fw={600} size="sm" mb="xs">
                              Top Processes by CPU (%)
                            </Text>
                            <ResponsiveContainer
                              width="100%"
                              height={Math.max(
                                200,
                                topProcessesByCpu.length * 32,
                              )}
                            >
                              <BarChart
                                data={topProcessesByCpu}
                                layout="vertical"
                                margin={{ left: 16, right: 24 }}
                              >
                                <CartesianGrid
                                  strokeDasharray="3 3"
                                  opacity={0.2}
                                />
                                <XAxis type="number" unit="%" fontSize={11} />
                                <YAxis
                                  type="category"
                                  dataKey="name"
                                  width={150}
                                  fontSize={11}
                                />
                                <Tooltip
                                  contentStyle={TOOLTIP_STYLE.contentStyle}
                                  labelFormatter={(_, payload) =>
                                    String(
                                      payload?.[0]?.payload?.fullName ?? "",
                                    )
                                  }
                                  formatter={(v) => `${Number(v).toFixed(2)}%`}
                                />
                                <Bar
                                  dataKey="value"
                                  name="CPU"
                                  fill={SERIES_COLORS[1]}
                                  radius={[0, 4, 4, 0]}
                                  isAnimationActive={false}
                                />
                              </BarChart>
                            </ResponsiveContainer>
                          </Paper>
                        </SimpleGrid>

                        <Table.ScrollContainer minWidth={680}>
                          <Table striped highlightOnHover withTableBorder>
                            <Table.Thead>
                              <Table.Tr>
                                <Table.Th>Name</Table.Th>
                                <Table.Th>Executable</Table.Th>
                                <Table.Th ta="right">CPU</Table.Th>
                                <Table.Th ta="right">Memory</Table.Th>
                              </Table.Tr>
                            </Table.Thead>
                            <Table.Tbody>
                              {processRows.slice(0, 100).map((p, idx) => (
                                <Table.Tr key={`${p.name}-${p.exe}-${idx}`}>
                                  <Table.Td fw={500}>{p.name}</Table.Td>
                                  <Table.Td>
                                    <Text
                                      size="xs"
                                      c="dimmed"
                                      truncate
                                      maw={360}
                                    >
                                      {p.exe || "—"}
                                    </Text>
                                  </Table.Td>
                                  <Table.Td
                                    ta="right"
                                    style={{
                                      fontVariantNumeric: "tabular-nums",
                                    }}
                                  >
                                    {p.cpu_perc.toFixed(2)}%
                                  </Table.Td>
                                  <Table.Td
                                    ta="right"
                                    style={{
                                      fontVariantNumeric: "tabular-nums",
                                    }}
                                  >
                                    {p.mem_mb > 1_024
                                      ? `${(p.mem_mb / 1_024).toFixed(2)} GB`
                                      : `${p.mem_mb.toFixed(1)} MB`}
                                  </Table.Td>
                                </Table.Tr>
                              ))}
                            </Table.Tbody>
                          </Table>
                        </Table.ScrollContainer>
                      </>
                    )}
                  </Stack>
                )}
              </Tabs.Panel>
            </Tabs>
          </Stack>
        )}
      </Stack>
    </Page>
  );
}
