from pathlib import Path
root = Path(__file__).resolve().parent
# Use the same 8 Hz preparer with the paired field inputs and field output cache.
exec(compile((root/'timing/prepare.py').read_text(), 'prepare-field-regression', 'exec'),
     {'__file__': str(root/'field/prepare.py')})
