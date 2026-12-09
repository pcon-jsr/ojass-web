def like_escape(text: str) -> str:
    """Make user input literal inside LIKE/ILIKE (use together with escape="\\")."""
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
