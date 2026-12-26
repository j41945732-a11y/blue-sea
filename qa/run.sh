#!/bin/bash
# 로컬 서버를 띄우고 QA 스크립트를 실행 후 서버 종료
cd /workspace/blue-sea
export LD_LIBRARY_PATH=/workspace/tmp/sysroot/usr/lib/x86_64-linux-gnu:$LD_LIBRARY_PATH
python3 -m http.server 8137 --bind 127.0.0.1 >/tmp/bs_server.log 2>&1 &
SRV=$!
sleep 0.8
python3 "$@"
RC=$?
kill $SRV 2>/dev/null
exit $RC
