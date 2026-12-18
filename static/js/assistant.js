// AI Wellness Assistant Chat Interactions

document.addEventListener('DOMContentLoaded', () => {
    const chatForm = document.getElementById('chatForm');
    const userInput = document.getElementById('userInput');
    const chatMessages = document.getElementById('chatMessages');
    const typingIndicator = document.getElementById('typingIndicator');

    if (!chatForm || !userInput || !chatMessages) return;

    // Scroll to bottom
    function scrollToBottom() {
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }
    scrollToBottom();

    // Append user message
    function appendUserMessage(text) {
        const bubble = document.createElement('div');
        bubble.className = 'chat-bubble chat-bubble-user';
        bubble.innerText = text;
        chatMessages.appendChild(bubble);
        scrollToBottom();
    }

    // Append AI response with markdown formatting (bold, italics, lists)
    function appendAIMessage(rawMarkdown) {
        const bubble = document.createElement('div');
        bubble.className = 'chat-bubble chat-bubble-assistant';
        
        // Simple client-side formatting for markdown
        let html = rawMarkdown
            .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
            .replace(/\*(.*?)\*/g, '<em>$1</em>')
            .replace(/\n\n/g, '<br><br>')
            .replace(/\n- /g, '<br>• ')
            .replace(/\n/g, '<br>');

        bubble.innerHTML = html;
        chatMessages.appendChild(bubble);
        scrollToBottom();
    }

    // Submit handler
    chatForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const msg = userInput.value.trim();
        if (!msg) return;

        appendUserMessage(msg);
        userInput.value = '';

        if (typingIndicator) typingIndicator.classList.remove('d-none');
        scrollToBottom();

        try {
            const res = await fetch('/api/assistant/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: msg })
            });
            const data = await res.json();
            if (typingIndicator) typingIndicator.classList.add('d-none');

            if (data.reply) {
                appendAIMessage(data.reply);
            } else {
                appendAIMessage("I'm sorry, I encountered an issue processing that. Please try again.");
            }
        } catch (err) {
            console.error(err);
            if (typingIndicator) typingIndicator.classList.add('d-none');
            appendAIMessage("Sorry, there was a network connection error.");
        }
    });

    // Quick prompt pills
    document.querySelectorAll('.quick-prompt-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const promptText = btn.getAttribute('data-prompt');
            if (promptText) {
                userInput.value = promptText;
                chatForm.dispatchEvent(new Event('submit'));
            }
        });
    });
});
