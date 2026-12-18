// Activity Tracker Charts and Sync Handlers

function initActivityCharts(dailyLabels, stepCounts, distanceData) {
    const ctx = document.getElementById('stepTrendChart');
    if (!ctx) return;

    new Chart(ctx, {
        type: 'line',
        data: {
            labels: dailyLabels,
            datasets: [
                {
                    label: 'Steps Walked',
                    data: stepCounts,
                    borderColor: '#2D5A43',
                    backgroundColor: 'rgba(216, 243, 220, 0.45)',
                    borderWidth: 3,
                    pointBackgroundColor: '#A3E635',
                    pointBorderColor: '#1B3B2B',
                    pointBorderWidth: 2,
                    pointRadius: 5,
                    fill: true,
                    tension: 0.3
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: '#1B3B2B',
                    titleFont: { family: 'Plus Jakarta Sans', weight: 700 },
                    bodyFont: { family: 'Plus Jakarta Sans' },
                    padding: 10,
                    cornerRadius: 8
                }
            },
            scales: {
                x: { grid: { display: false } },
                y: {
                    beginAtZero: true,
                    grid: { color: 'rgba(229, 231, 235, 0.7)' },
                    ticks: {
                        callback: val => val.toLocaleString()
                    }
                }
            }
        }
    });
}

async function triggerHealthSync() {
    const btn = document.getElementById('syncHealthBtn');
    const statusText = document.getElementById('syncStatusFeedback');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<span class="spinner-border spinner-border-sm me-2"></span> Syncing...`;
    }
    
    try {
        const res = await fetch('/api/health/sync', { method: 'POST' });
        const data = await res.json();
        if (data.success) {
            if (statusText) statusText.innerText = data.message;
            setTimeout(() => location.reload(), 800);
        } else {
            alert(data.message || 'Health Sync failed.');
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = `<i class="bi bi-arrow-repeat me-1"></i> Sync Now`;
            }
        }
    } catch (err) {
        console.error(err);
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = `<i class="bi bi-arrow-repeat me-1"></i> Sync Now`;
        }
    }
}
