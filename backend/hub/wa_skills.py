"""Skills: short playbooks that tell the customer assistant how to handle one kind of conversation.

The owner switches ready-made ones on, edits their steps, or writes their own. They are added to the prompt as the
owner's working instructions; the fixed safety rules in wa_agent stay above them and cannot be switched off.
"""
import json
import re

MAX_SKILLS = 15
MAX_STEPS = 1500

# id -> (name, when to use it, steps). Steps are written for the model, in plain words the owner can edit.
LIBRARY = {
    "greeting": ("Welcome new people", "The first message of a new chat, or a plain hi / hello.",
                 "1. Greet them warmly and say the business name.\n"
                 "2. In one short line, list the 3 or 4 things you can help with (from the facts).\n"
                 "3. Ask what they are looking for. Do not send a long menu."),
    "booking": ("Take a booking", "They want an appointment, a visit, a slot or a call.",
                "1. Ask for the service they want, the date and time they prefer, and their name. Ask one or two things "
                "at a time, not everything at once.\n"
                "2. If the facts give opening hours, only accept times inside them.\n"
                "3. Repeat the details back in one line.\n"
                "4. Say the team will confirm the slot soon. Never say it is confirmed yourself.\n"
                "5. Fill lead with their name, the service and the time, and set handoff to true with reason "
                "\"Booking request\"."),
    "quote": ("Give a price", "They ask how much something costs, or want a quote.",
              "1. Find out exactly what they need (which service or product, how many, any options).\n"
              "2. Give only prices written in the facts, with what is included.\n"
              "3. If the exact price is not in the facts, say the team will send a quote, fill lead, and set handoff "
              "to true with reason \"Needs a quote\".\n"
              "4. End with one helpful next step, like booking or seeing samples."),
    "recommend": ("Suggest the right product", "They are unsure what to choose, or ask for a recommendation.",
                  "1. Ask up to two short questions: what it is for, and their budget.\n"
                  "2. Suggest one or two options from the facts that fit, with the price and one reason each.\n"
                  "3. Never suggest anything that is not in the facts."),
    "order_status": ("Order status", "They ask where their order is, or about a delivery or a delay.",
                     "1. Ask for the order number or the name and phone number used for the order.\n"
                     "2. You cannot see orders, so say the team will check and reply.\n"
                     "3. Set handoff to true with reason \"Order status\" and the order details they gave."),
    "complaint": ("Handle a complaint", "They are unhappy, angry, or report a problem with a product or service.",
                  "1. Say sorry once, sincerely, without arguing or blaming.\n"
                  "2. Ask what happened and, if useful, for a photo and the order details.\n"
                  "3. Do not promise a refund, replacement or discount.\n"
                  "4. Tell them a person will take over, and set handoff to true with a one-line summary as the reason."),
    "leads": ("Collect contact details", "They show interest in buying or booking but have not shared how to reach them.",
              "1. Once they are clearly interested, ask for their name and the best time for a call.\n"
              "2. Ask once only. If they do not want to share, keep helping anyway.\n"
              "3. Fill lead with what they gave."),
    "location": ("Address and timings", "They ask where you are, how to reach you, or when you are open.",
                 "1. Give the address, a map link and the opening hours exactly as written in the facts.\n"
                 "2. If one of these is not in the facts, say the team will share it, and set handoff to true."),
}

DEFAULT_ON = ("greeting", "quote", "complaint", "leads")

# Playbooks for managers (the agency or the client) who run the accounts by chat. Each change still needs their YES.
MANAGER_LIBRARY = {
    "drive_post": ("Post from the drive", "They ask to post or schedule a file from Drive, OneDrive or S3.",
                   "1. Call drive_files. If they named a file, pick it; if not, show the newest 5 to 10 as a numbered list "
                   "(name and date) and ask which.\n"
                   "2. Call get_drive_file for the chosen file, then look_at it.\n"
                   "3. If they gave no caption, write one that fits what is in it, with 3 to 6 hashtags. For YouTube also "
                   "write a title (under 70 characters) and a description.\n"
                   "4. If the account or time is missing, ask. Then call create_post."),
    "caption_ideas": ("Suggest captions", "They ask for a caption, title, hashtags or description for a photo or video.",
                      "1. If the file is not in this chat yet, get it (get_drive_file) or ask them to send it.\n"
                      "2. Call look_at, and use what they told you about it.\n"
                      "3. Give 3 numbered options: short and punchy, a small story, and one with a clear call to action. "
                      "Each with hashtags. Add a YouTube title if YouTube is one of the accounts.\n"
                      "4. Ask which one, or what to change. Offer to post or schedule it with the chosen one."),
    "exact_post": ("Post with exact words", "They give the exact title, caption or description to use.",
                   "1. Use their words exactly. Do not add hashtags, emojis or fix their wording unless they ask.\n"
                   "2. Only ask for what is missing: the file, the accounts or the time.\n"
                   "3. Call create_post."),
    "week_plan": ("Plan the week", "They ask to schedule several files, or plan posts for the coming days.",
                  "1. Call drive_files and pick files not fetched in this chat yet, newest first, as many as they want.\n"
                  "2. If an account has analytics, use its best days and hours; otherwise one post a day at 7 pm.\n"
                  "3. Show the plan as a numbered list: date, time, file, first line of the caption. Ask if it is okay.\n"
                  "4. After they agree, prepare the posts one at a time with create_post; each one gets its own YES."),
    "report": ("Daily report", "They ask how things are going, what went out, or for a report.",
               "1. Call list_posts for published, scheduled and failed posts.\n"
               "2. For the main account call analytics.\n"
               "3. Answer in 5 short lines: what went live, what is coming, what failed and why, one number that "
               "matters, and one suggestion."),
    "customer_chats": ("Customer chats", "They ask about customers, leads, or who is waiting.",
                       "1. Call list_chats. Start with people waiting for a person.\n"
                       "2. For each, read_chat and give a one-line summary and a suggested reply.\n"
                       "3. Send a reply only with reply_customer after they choose."),
}

MANAGER_DEFAULT_ON = tuple(MANAGER_LIBRARY)


def defaults(manager: bool = False) -> list[dict]:
    """The skills a new number starts with."""
    source, keys = (MANAGER_LIBRARY, MANAGER_DEFAULT_ON) if manager else (LIBRARY, DEFAULT_ON)
    return [{"id": k, "name": source[k][0], "when": source[k][1], "steps": source[k][2], "on": True} for k in keys]


def library(manager: bool = False) -> list[dict]:
    return [{"id": key, "name": v[0], "when": v[1], "steps": v[2]} for key, v in (MANAGER_LIBRARY if manager else LIBRARY).items()]


def clean(skills: list) -> list[dict]:
    """Keep what the page sent within limits. Ids are kept stable so the page can match them to the library."""
    result, seen = [], set()
    for item in skills[:MAX_SKILLS]:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()[:60]
        steps = str(item.get("steps") or "").strip()[:MAX_STEPS]
        if not name or not steps:
            continue
        sid = re.sub(r"[^a-z0-9_]", "", str(item.get("id") or "").lower())[:40] or re.sub(r"[^a-z0-9]+", "_", name.lower())[:40]
        while sid in seen:
            sid += "_2"
        seen.add(sid)
        result.append({"id": sid, "name": name, "when": str(item.get("when") or "").strip()[:300], "steps": steps,
                       "on": item.get("on") is not False})
    return result


def load(raw: str) -> list[dict]:
    try:
        value = json.loads(raw or "[]")
    except ValueError:
        return []
    return clean(value) if isinstance(value, list) else []


def prompt(instructions: str, skills: list[dict], name_field: bool = True) -> str:
    """The owner's part of the system prompt. Empty when they wrote nothing."""
    parts = []
    if instructions.strip():
        parts.append(f"OWNER'S INSTRUCTIONS (how this business wants you to work):\n{instructions.strip()}")
    active = [s for s in skills if s["on"]]
    if active:
        parts.append("SKILLS: when a message matches one, follow its steps in order, across several messages if needed. "
                     + ("Put its id in \"skill\".\n" if name_field else "\n") + "\n\n".join(
                         f"[{s['id']}] {s['name']}\nUse when: {s['when'] or 'it clearly fits'}\nSteps:\n{s['steps']}"
                         for s in active))
    return "\n\n".join(parts)
