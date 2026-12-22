import sys, os, re
root = sys.argv[1]
chars = set(chr(c) for c in range(0x20, 0x7f))
# Big5 level-1 common characters (frequently used traditional Chinese, ~5400)
for hi in range(0xA4, 0xC7):
    for lo in list(range(0x40, 0x7F)) + list(range(0xA1, 0xFF)):
        try:
            chars.add(bytes([hi, lo]).decode('big5'))
        except Exception:
            pass
# Big5 symbols/punctuation block
for hi in range(0xA1, 0xA4):
    for lo in list(range(0x40, 0x7F)) + list(range(0xA1, 0xFF)):
        try: chars.add(bytes([hi, lo]).decode('big5'))
        except Exception: pass
for d in ['godot/scripts', 'godot/data', 'godot/scenes', 'src/data', 'godot/tests']:
    for dp, _, fs in os.walk(os.path.join(root, d)):
        for f in fs:
            if f.endswith(('.gd', '.json', '.tscn', '.ts')):
                chars.update(open(os.path.join(dp, f), encoding='utf-8', errors='ignore').read())
chars = {c for c in chars if c.isprintable() or c == ' '}
sys.stdout.write(''.join(sorted(chars)))
