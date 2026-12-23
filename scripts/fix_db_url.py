"""Fix DATABASE_URL with proper URL encoding for special characters in password"""
from urllib.parse import quote_plus
import os
from pathlib import Path

# Read current .env
env_path = Path(".env")
if not env_path.exists():
    print("ERROR: .env file not found")
    exit(1)

env_content = env_path.read_text()

# Ask for PostgreSQL credentials
print("Enter your PostgreSQL credentials:")
username = input("Username (default: postgres): ").strip() or "postgres"
password = input("Password: ").strip()

if not password:
    print("ERROR: Password is required")
    exit(1)

# URL-encode the password
encoded_password = quote_plus(password)

# Create new DATABASE_URLs
database_url = f"postgresql+psycopg://{username}:{encoded_password}@localhost:5433/twiggy"
test_database_url = f"postgresql+psycopg://{username}:{encoded_password}@localhost:5433/twiggy_test"

# Update .env file
lines = env_content.split('\n')
new_lines = []

for line in lines:
    if line.startswith('DATABASE_URL='):
        new_lines.append(f'DATABASE_URL={database_url}')
    elif line.startswith('TEST_DATABASE_URL='):
        new_lines.append(f'TEST_DATABASE_URL={test_database_url}')
    else:
        new_lines.append(line)

# Write updated .env
env_path.write_text('\n'.join(new_lines))

print("\n✓ DATABASE_URL updated successfully!")
print(f"  Username: {username}")
print(f"  Port: 5433")
print(f"  Databases: twiggy, twiggy_test")
