import warnings; warnings.filterwarnings('ignore')
import sys; sys.path.insert(0,'/tmp/w')
from th import *; import dv
dv.test('溫度',full,t,ref,('2019-04-01','2026-12-31'),True); dv.test('寬度13-26',full,br,ref,('2013-10-01','2026-12-31'),True)
