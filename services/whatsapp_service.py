import requests
from config import Config
from database import execute_db

def send_whatsapp_message(to_phone, message_text, user_id=None):
    """
    Dispatch WhatsApp message via WhatsApp Business Cloud API.
    If credentials are missing, logs as a simulated delivery with clear indication.
    """
    if not Config.WHATSAPP_API_TOKEN or not Config.WHATSAPP_PHONE_NUMBER_ID:
        # Structured realistic simulation when API credentials are not yet configured
        log_entry = {
            "status": "simulated",
            "reason": "WHATSAPP_API_TOKEN or WHATSAPP_PHONE_NUMBER_ID not configured in .env",
            "to": to_phone,
            "message": message_text
        }
        print(f"[NutriSync WhatsApp Simulation] To: {to_phone} | Msg: {message_text}")
        
        if user_id:
            execute_db("""
                INSERT INTO notifications (user_id, type, title, message, channel, status)
                VALUES (%s, 'whatsapp_simulation', 'WhatsApp Reminder (Simulated)', %s, 'whatsapp', 'simulated')
            """, (user_id, message_text))
            
        return {
            "success": True,
            "mode": "simulation",
            "details": "Message queued in NutriSync Simulation Mode. Add Meta WhatsApp Cloud API credentials to .env for live transmission.",
            "data": log_entry
        }
    
    # Real WhatsApp Business Cloud API transmission
    url = f"https://graph.facebook.com/v18.0/{Config.WHATSAPP_PHONE_NUMBER_ID}/messages"
    headers = {
        "Authorization": f"Bearer {Config.WHATSAPP_API_TOKEN}",
        "Content-Type": "application/json"
    }
    payload = {
        "messaging_product": "whatsapp",
        "to": to_phone.replace("+", "").replace(" ", "").replace("-", ""),
        "type": "text",
        "text": {"body": message_text}
    }
    
    try:
        res = requests.post(url, json=payload, headers=headers, timeout=10)
        res_data = res.json()
        
        status = "delivered" if res.status_code == 200 else "failed"
        if user_id:
            execute_db("""
                INSERT INTO notifications (user_id, type, title, message, channel, status)
                VALUES (%s, 'whatsapp_live', 'WhatsApp Live Reminder', %s, 'whatsapp', %s)
            """, (user_id, message_text, status))
            
        return {
            "success": res.status_code == 200,
            "mode": "live",
            "response": res_data
        }
    except Exception as e:
        print("[WhatsApp Cloud API Error]", e)
        return {"success": False, "error": str(e)}

def format_chatwoot_widget_script():
    """Generate HTML snippet to inject Chatwoot live widget when configured."""
    if not Config.CHATWOOT_BASE_URL or not Config.CHATWOOT_WEBSITE_TOKEN:
        return ""
    
    return f"""
    <!-- Chatwoot Live Widget Integration -->
    <script>
      (function(d,t) {{
        var BASE_URL="{Config.CHATWOOT_BASE_URL}";
        var g=d.createElement(t),s=d.getElementsByTagName(t)[0];
        g.src=BASE_URL+"/packs/js/sdk.js";
        g.defer = true;
        g.async = true;
        s.parentNode.insertBefore(g,s);
        g.onload=function(){{
          window.chatwootSDK.run({{
            websiteToken: '{Config.CHATWOOT_WEBSITE_TOKEN}',
            baseUrl: BASE_URL
          }})
        }}
      }})(document,"script");
    </script>
    """
