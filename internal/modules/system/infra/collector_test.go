package infra

import (
	"testing"

	"hscc/internal/modules/system/domain"
)

func TestIsPhysicalBlockDevice(t *testing.T) {
	linuxCases := []struct {
		name string
		want bool
	}{
		{"sda", true},
		{"sda1", false},
		{"nvme0n1", true},
		{"nvme0n1p1", false},
		{"mmcblk0", true},
		{"mmcblk0p2", false},
		{"vda", true},
		{"vda1", false},
		{"loop0", false},
		{"dm-0", false},
		{"zram0", false},
	}

	for _, tc := range linuxCases {
		if got := isPhysicalBlockDevice(tc.name, false); got != tc.want {
			t.Errorf("isPhysicalBlockDevice(%q, linux) = %v, want %v", tc.name, got, tc.want)
		}
	}

	if !isPhysicalBlockDevice("C:", true) {
		t.Errorf("expected Windows volume name to be accepted")
	}
	if isPhysicalBlockDevice(" ", true) {
		t.Errorf("expected blank Windows name to be rejected")
	}
}

func TestPowerEstimationAndTariff(t *testing.T) {
	idle := estimatePowerWatts(12.0, 40.0, 0, 0, 0)
	if idle != 12.0 {
		t.Fatalf("expected exact idle wattage 12.0, got %v", idle)
	}

	peak := estimatePowerWatts(12.0, 40.0, 100, 100, 100*1024*1024)
	if peak != 40.0 {
		t.Fatalf("expected exact peak wattage 40.0, got %v", peak)
	}

	mid := estimatePowerWatts(12.0, 40.0, 50, 50, 40*1024*1024)
	if mid <= 12.0 || mid >= 40.0 {
		t.Fatalf("expected mid wattage between 12 and 40, got %v", mid)
	}

	info := buildPowerInfo("estimated", true, nil, 20.0, 12.0, 40.0, 3000)
	if info.DailyKWh != 0.48 {
		t.Errorf("expected 0.48 kWh/day for 20W, got %v", info.DailyKWh)
	}
	if info.MonthlyKWh != 14.4 {
		t.Errorf("expected 14.4 kWh/month, got %v", info.MonthlyKWh)
	}
	if info.MonthlyCostVnd != 43200 {
		t.Errorf("expected 43200 VND/month, got %d", info.MonthlyCostVnd)
	}
}

func TestAggregateTemperatureSensors(t *testing.T) {
	empty := aggregateTemperatureSensors(nil)
	if empty.Supported || empty.Celsius != nil || empty.MaxCelsius != nil {
		t.Fatalf("expected unsupported temperature when no sensors, got %+v", empty)
	}

	res := aggregateTemperatureSensors([]domain.TempSensor{
		{Label: "Core 0", Celsius: 59.0},
		{Label: "Core 2", Celsius: 61.0},
	})
	if !res.Supported || res.Celsius == nil || *res.Celsius != 60.0 {
		t.Fatalf("expected average 60.0°C, got %+v", res)
	}
	if res.MaxCelsius == nil || *res.MaxCelsius != 61.0 {
		t.Fatalf("expected max 61.0°C, got %+v", res)
	}
	if len(res.Sensors) != 2 {
		t.Fatalf("expected 2 sensors, got %d", len(res.Sensors))
	}
}
