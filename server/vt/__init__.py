"""Video Tool."""
import os as _os

# numpy's maths library reserves ~30 MB of buffers per CPU core when it loads (12 cores: the idle server went from 66 MB to 420 MB).
# Our numpy work is element-wise or small matrix-vector lookups, fast on one thread; the heavy AI work runs in torch / ctranslate2,
# which have their own thread settings. A value the person set is kept. (docs/plans/PLAN-RUST.MD, step R0)
_os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
