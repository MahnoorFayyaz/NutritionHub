// Dashboard Interactive Charts and Quick Actions

function initDashboardCharts(labels, stepData, calorieData) {
    const ctx = document.getElementById('weeklyActivityChart');
    if (!ctx) return;

    new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [
                {
                    label: 'Steps Walked',
                    data: stepData,
                    backgroundColor: 'rgba(163, 230, 53, 0.85)', // Lime accent
                    borderRadius: 8,
                    yAxisID: 'y'
                },
                {
                    label: 'Calories Consumed',
                    data: calorieData,
                    type: 'line',
                    borderColor: '#2D5A43',
                    backgroundColor: 'rgba(45, 90, 67, 0.1)',
                    borderWidth: 2.5,
                    pointBackgroundColor: '#2D5A43',
                    pointRadius: 4,
                    fill: false,
                    tension: 0.35,
                    yAxisID: 'y1'
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: {
                mode: 'index',
                intersect: false,
            },
            plugins: {
                legend: {
                    position: 'top',
                    labels: {
                        boxWidth: 12,
                        usePointStyle: true,
                        font: { family: 'Plus Jakarta Sans', size: 12, weight: 600 }
                    }
                },
                tooltip: {
                    backgroundColor: '#1B3B2B',
                    titleFont: { family: 'Plus Jakarta Sans', size: 13, weight: 700 },
                    bodyFont: { family: 'Plus Jakarta Sans', size: 12 },
                    padding: 10,
                    cornerRadius: 8
                }
            },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: { font: { family: 'Plus Jakarta Sans', size: 12 } }
                },
                y: {
                    type: 'linear',
                    display: true,
                    position: 'left',
                    title: { display: true, text: 'Steps', font: { size: 11, weight: 600 } },
                    grid: { color: 'rgba(229, 231, 235, 0.6)' }
                },
                y1: {
                    type: 'linear',
                    display: true,
                    position: 'right',
                    title: { display: true, text: 'Calories (kcal)', font: { size: 11, weight: 600 } },
                    grid: { drawOnChartArea: false }
                }
            }
        }
    });
}

// Quick Add Water
async function quickAddWater(amountMl = 250) {
    try {
        const res = await fetch('/api/water/add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ amount_ml: amountMl })
        });
        const data = await res.json();
        if (data.success) {
            location.reload();
        } else {
            alert(data.message || 'Failed to log water intake.');
        }
    } catch (err) {
        console.error(err);
    }
}
