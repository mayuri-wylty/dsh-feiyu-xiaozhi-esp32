# 把构建好的固件烧录到面包板（ESP32-S3）
# 用法：
#   pwsh -File flash-firmware.ps1 -Ports                          # 只列串口
#   pwsh -File flash-firmware.ps1 -Port COM3 -Firmware C:\esp32\xiaozhi-esp32
#
# 注意：不要烧 build/merged-binary.bin —— 它从 0x0 连续写入，会把 0x9000 的
# NVS（Wi-Fi 凭据）一并覆盖。这里按 build/flash_args 的分区偏移逐镜像写入，
# 与 idf.py flash 等价，不会动 NVS。
# 需先激活 ESP-IDF（. <IDF>\export.ps1），使 python 指向带 esptool 的 IDF 环境。
# 波特率默认 230400：460800 实测会中途掉 USB。
# 只写 assets 分区（形象包 / 语音资源）：
#   pwsh -File flash-firmware.ps1 -Port COM3 -AssetsOnly D:\path\assets-1a2b3c4d5e6f7a8b.bin
# 形象包在线推送中断（断电、Wi-Fi 掉、设备重启）会把 assets 分区写坏，
# 固件之后每次开机都卡在下载检查上 —— 那就接 USB 用这一条把它写回来。
param(
    [string]$Port = $env:FEIYU_FLASH_PORT,
    [string]$Firmware = $env:FEIYU_FIRMWARE_DIR,
    [int]$Baud = 230400,
    [string]$AssetsOnly = '',
    [switch]$AssetsOnlyDefault,
    [switch]$Ports
)
$ErrorActionPreference = 'Stop'

Write-Host '=== 串口列表 ==='
Get-CimInstance Win32_SerialPort | Select-Object DeviceID, Description | Format-Table -AutoSize
if ($Ports) { exit 0 }

if (-not $Port) { Write-Error '缺少 -Port（例如 COM3，或设置 FEIYU_FLASH_PORT）'; exit 2 }

$ASSETS_OFFSET = '0x800000'   # partitions/v2/16m.csv: assets, data, spiffs, 0x800000, 8M（本板 16MB Flash）
$ASSETS_MAX = 8MB

if ($AssetsOnly -or $AssetsOnlyDefault) {
    $bin = $AssetsOnly
    if (-not $bin) {
        # 没给路径就取默认产物目录里最新的一个包（~/.feiyu-ai/avatar/dist）
        $dist = Join-Path $env:USERPROFILE '.feiyu-ai\avatar\dist'
        $bin = Get-ChildItem -Path $dist -Filter 'assets-*.bin' -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName
        if (-not $bin) { Write-Error "没找到形象包：$dist\assets-*.bin（先跑 feiyu avatar pack）"; exit 2 }
    }
    if (-not (Test-Path $bin)) { Write-Error "形象包不存在: $bin"; exit 2 }
    $size = (Get-Item $bin).Length
    if ($size -le 0) { Write-Error "形象包是空文件: $bin"; exit 2 }
    if ($size -gt $ASSETS_MAX) { Write-Error ("形象包 {0:N0} 字节 > 8MB 分区容量，拒绝写入" -f $size); exit 2 }
    Write-Host ("只写 assets 分区：{0} ({1:N0} 字节) -> {2} @ {3}" -f (Split-Path $bin -Leaf), $size, $ASSETS_OFFSET, $Port)
    & python -m esptool --chip esp32s3 -p $Port -b $Baud --before default-reset --after hard-reset write-flash $ASSETS_OFFSET $bin
    $acode = $LASTEXITCODE
    Write-Host "FLASH_EXIT=$acode"
    exit $acode
}

if (-not $Firmware) { Write-Error '缺少 -Firmware（或设置 FEIYU_FIRMWARE_DIR）'; exit 2 }
$build = Join-Path $Firmware 'build'
$flashArgs = Join-Path $build 'flash_args'
if (-not (Test-Path $flashArgs)) { Write-Error "flash_args 不存在: $flashArgs（先构建）"; exit 2 }
Write-Host "烧录（按 flash_args 分区偏移）-> $Port @ $Baud"

Push-Location $build
try {
    & python -m esptool --chip esp32s3 -p $Port -b $Baud --before default-reset --after hard-reset write-flash "@flash_args"
    $code = $LASTEXITCODE
}
finally {
    Pop-Location
}
Write-Host "FLASH_EXIT=$code"
exit $code
