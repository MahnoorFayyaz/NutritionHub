// Wellness Hub Habit Toggler and Modal Helpers

async function toggleHabitStatus(habitId) {
    try {
        const res = await fetch(`/api/habits/toggle/${habitId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });
        const data = await res.json();
        if (data.success) {
            location.reload();
        } else {
            alert('Could not update habit.');
        }
    } catch (err) {
        console.error(err);
    }
}
