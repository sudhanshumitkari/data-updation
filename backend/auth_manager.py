import os
import json
import time
import uuid
import base64
import hashlib
import secrets
import threading
from typing import Dict, Any, Optional, Tuple

DATA_DIR = os.path.join(os.path.dirname(__file__), "data")
USERS_FILE = os.path.join(DATA_DIR, "users.json")
SESSIONS_FILE = os.path.join(DATA_DIR, "sessions.json")
RESET_TOKENS_FILE = os.path.join(DATA_DIR, "reset_tokens.json")

SESSION_DURATION = 7 * 24 * 3600  # 7 days in seconds
RESET_DURATION = 3600  # 1 hour in seconds

class AuthManager:
    """Thread-safe user authentication and session manager."""

    def __init__(self):
        self._lock = threading.Lock()
        os.makedirs(DATA_DIR, exist_ok=True)
        self._init_files()

    def _init_files(self):
        if not os.path.exists(USERS_FILE):
            with open(USERS_FILE, "w", encoding="utf-8") as f:
                json.dump([], f)
        if not os.path.exists(SESSIONS_FILE):
            with open(SESSIONS_FILE, "w", encoding="utf-8") as f:
                json.dump({}, f)
        if not os.path.exists(RESET_TOKENS_FILE):
            with open(RESET_TOKENS_FILE, "w", encoding="utf-8") as f:
                json.dump({}, f)

    def _read_users(self) -> list:
        try:
            with open(USERS_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return []

    def _write_users(self, users: list):
        with open(USERS_FILE, "w", encoding="utf-8") as f:
            json.dump(users, f, indent=2)

    def _read_sessions(self) -> Dict[str, Any]:
        try:
            with open(SESSIONS_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return {}

    def _write_sessions(self, sessions: Dict[str, Any]):
        with open(SESSIONS_FILE, "w", encoding="utf-8") as f:
            json.dump(sessions, f, indent=2)

    def _read_reset_tokens(self) -> Dict[str, Any]:
        try:
            with open(RESET_TOKENS_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return {}

    def _write_reset_tokens(self, tokens: Dict[str, Any]):
        with open(RESET_TOKENS_FILE, "w", encoding="utf-8") as f:
            json.dump(tokens, f, indent=2)

    @staticmethod
    def _hash_password(password: str, salt: Optional[str] = None) -> Tuple[str, str]:
        if not salt:
            salt = secrets.token_hex(16)
        pwd_hash = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), salt.encode("utf-8"), 100000
        ).hex()
        return pwd_hash, salt

    @staticmethod
    def _verify_password(password: str, hashed: str, salt: str) -> bool:
        check_hash, _ = AuthManager._hash_password(password, salt)
        return secrets.compare_digest(check_hash, hashed)

    @staticmethod
    def _decode_jwt_payload(jwt_token: str) -> Optional[Dict[str, Any]]:
        try:
            parts = jwt_token.split(".")
            if len(parts) < 2:
                return None
            payload_b64 = parts[1]
            rem = len(payload_b64) % 4
            if rem > 0:
                payload_b64 += "=" * (4 - rem)
            decoded = base64.urlsafe_b64decode(payload_b64).decode("utf-8")
            return json.loads(decoded)
        except Exception:
            return None

    def _create_session(self, user: Dict[str, Any]) -> Tuple[str, int]:
        token = secrets.token_urlsafe(32)
        expires_at = int((time.time() + SESSION_DURATION) * 1000)
        sessions = self._read_sessions()
        now_ms = int(time.time() * 1000)
        sessions = {k: v for k, v in sessions.items() if v.get("expires_at", 0) > now_ms}
        sessions[token] = {
            "user_id": user["id"],
            "email": user["email"],
            "expires_at": expires_at
        }
        self._write_sessions(sessions)
        return token, expires_at

    def get_public_user(self, user: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "id": user.get("id"),
            "email": user.get("email"),
            "name": user.get("name"),
            "picture": user.get("picture"),
            "provider": user.get("provider", "email")
        }

    def google_login(self, credential: Optional[str] = None, profile: Optional[Dict[str, Any]] = None) -> Tuple[Dict[str, Any], str, int]:
        with self._lock:
            email = None
            name = None
            picture = None
            sub = None

            if credential:
                payload = self._decode_jwt_payload(credential)
                if payload:
                    email = payload.get("email")
                    name = payload.get("name")
                    picture = payload.get("picture")
                    sub = payload.get("sub")

            if not email and profile:
                email = profile.get("email")
                name = profile.get("name")
                picture = profile.get("picture")
                sub = profile.get("id") or profile.get("sub")

            if not email:
                raise ValueError("Could not extract email from Google credential.")

            email = email.strip().lower()
            users = self._read_users()
            user = next((u for u in users if u.get("email", "").strip().lower() == email), None)

            if not user:
                user = {
                    "id": f"usr_{uuid.uuid4().hex[:12]}",
                    "email": email,
                    "name": name or email.split("@")[0],
                    "picture": picture,
                    "provider": "google",
                    "google_id": sub,
                    "created_at": int(time.time() * 1000)
                }
                users.append(user)
                self._write_users(users)
            else:
                updated = False
                if picture and user.get("picture") != picture:
                    user["picture"] = picture
                    updated = True
                if name and not user.get("name"):
                    user["name"] = name
                    updated = True
                if updated:
                    self._write_users(users)

            token, expires_at = self._create_session(user)
            return self.get_public_user(user), token, expires_at

    def signup(self, name: str, email: str, password: str) -> Tuple[Dict[str, Any], str, int]:
        with self._lock:
            clean_email = email.strip().lower()
            if not clean_email or "@" not in clean_email:
                raise ValueError("Invalid email address.")
            if not password or len(password) < 6:
                raise ValueError("Password must be at least 6 characters.")

            users = self._read_users()
            if any(u.get("email", "").strip().lower() == clean_email for u in users):
                raise ValueError("An account with this email already exists.")

            pwd_hash, salt = self._hash_password(password)
            user = {
                "id": f"usr_{uuid.uuid4().hex[:12]}",
                "email": clean_email,
                "name": name.strip() or clean_email.split("@")[0],
                "picture": None,
                "provider": "email",
                "password_hash": pwd_hash,
                "salt": salt,
                "created_at": int(time.time() * 1000)
            }
            users.append(user)
            self._write_users(users)

            token, expires_at = self._create_session(user)
            return self.get_public_user(user), token, expires_at

    def login(self, email: str, password: str) -> Tuple[Dict[str, Any], str, int]:
        with self._lock:
            clean_email = email.strip().lower()
            users = self._read_users()
            user = next((u for u in users if u.get("email", "").strip().lower() == clean_email), None)

            if not user:
                raise ValueError("Invalid email or password.")

            if user.get("provider") == "google" and not user.get("password_hash"):
                raise ValueError("This account uses Google Sign-In. Please sign in with Google.")

            if not self._verify_password(password, user.get("password_hash", ""), user.get("salt", "")):
                raise ValueError("Invalid email or password.")

            token, expires_at = self._create_session(user)
            return self.get_public_user(user), token, expires_at

    def get_user_by_token(self, token: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            sessions = self._read_sessions()
            sess = sessions.get(token)
            if not sess:
                return None

            if int(time.time() * 1000) > sess.get("expires_at", 0):
                del sessions[token]
                self._write_sessions(sessions)
                return None

            users = self._read_users()
            user = next((u for u in users if u.get("id") == sess.get("user_id")), None)
            return self.get_public_user(user) if user else None

    def revoke_session(self, token: str):
        with self._lock:
            sessions = self._read_sessions()
            if token in sessions:
                del sessions[token]
                self._write_sessions(sessions)

    def create_password_reset(self, email: str) -> Tuple[str, str]:
        with self._lock:
            clean_email = email.strip().lower()
            users = self._read_users()
            user = next((u for u in users if u.get("email", "").strip().lower() == clean_email), None)
            if not user:
                raise ValueError("No account found with this email address.")

            reset_token = secrets.token_urlsafe(32)
            tokens = self._read_reset_tokens()
            now = int(time.time())
            tokens = {k: v for k, v in tokens.items() if v.get("expires_at", 0) > now}
            tokens[reset_token] = {
                "email": clean_email,
                "expires_at": now + RESET_DURATION
            }
            self._write_reset_tokens(tokens)
            return reset_token, clean_email

    def verify_reset_token(self, token: str) -> Tuple[bool, Optional[str]]:
        with self._lock:
            tokens = self._read_reset_tokens()
            data = tokens.get(token)
            if not data:
                return False, None
            if int(time.time()) > data.get("expires_at", 0):
                del tokens[token]
                self._write_reset_tokens(tokens)
                return False, None
            return True, data.get("email")

    def reset_password(self, token: str, new_password: str) -> bool:
        with self._lock:
            valid, email = self.verify_reset_token(token)
            if not valid or not email:
                raise ValueError("Reset link has expired or is invalid.")

            if len(new_password) < 6:
                raise ValueError("Password must be at least 6 characters.")

            users = self._read_users()
            user = next((u for u in users if u.get("email", "").strip().lower() == email), None)
            if not user:
                raise ValueError("Account not found.")

            pwd_hash, salt = self._hash_password(new_password)
            user["password_hash"] = pwd_hash
            user["salt"] = salt
            user["provider"] = "email"
            self._write_users(users)

            tokens = self._read_reset_tokens()
            if token in tokens:
                del tokens[token]
                self._write_reset_tokens(tokens)

            return True

auth_manager = AuthManager()
