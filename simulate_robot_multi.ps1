<#
  simulate_robot_multi.ps1

  Simulates the robot uploading images for a scan session.

  WORKFLOW:
    1. On the dashboard, build the waypoint map in the Virtual Tour tab
    2. Click "Save Tour" — this persists the route to Flask
    3. Set the Tour ID in Live Control, then click "Start Scan"
    4. Copy the session ID shown in the dashboard (or from localStorage sentinel.session_id)
    5. Set $SessionId below and run this script from the folder containing your P*.jpg images

  The script fetches the waypoint list from Flask — you do NOT need to define
  waypoints here. Images are distributed evenly across however many waypoints
  the session has.

  Requires curl.exe (built into Windows 10/11).
#>

# ---- EDIT THESE -------------------------------------------------------------
$ApiBase      = "http://localhost:5000"
$SessionId    = "run_b71e5493c3"   # paste from dashboard / localStorage sentinel.session_id
$DelaySeconds = 1.2
$ImagesPerWaypoint = 0   # 0 = distribute evenly across all waypoints
# -----------------------------------------------------------------------------

# --- Fetch session info from Flask -------------------------------------------
Write-Host "Fetching session info from $ApiBase/session/status/$SessionId/waypoints..." -ForegroundColor Cyan
try {
    $sessionInfo = Invoke-RestMethod -Uri "$ApiBase/session/status/$SessionId/waypoints" -Method Get
} catch {
    Write-Error "Could not reach Flask or session not found. Is the server running and is the session ID correct?"
    exit 1
}

$TourId   = $sessionInfo.tour_id
$Waypoints = $sessionInfo.waypoints

if ($Waypoints.Count -eq 0) {
    Write-Error "Session has no waypoints. Save the tour and start a session from the dashboard first."
    exit 1
}

Write-Host "Tour: $TourId  |  Waypoints: $($Waypoints.Count)" -ForegroundColor Green
foreach ($wp in $Waypoints) {
    Write-Host "  - $($wp.id)  ($($wp.name))"
}

# --- Gather images -----------------------------------------------------------
$allImages = Get-ChildItem -Filter "P*.jpg" | Sort-Object Name
if ($allImages.Count -eq 0) {
    Write-Error "No P*.jpg images found in current directory."
    exit 1
}

# Distribute images evenly; last waypoint gets any remainder
$baseCount = [math]::Floor($allImages.Count / $Waypoints.Count)
$remainder = $allImages.Count % $Waypoints.Count

# --- Helpers -----------------------------------------------------------------
function Send-Telemetry($sid, $body) {
    $json = $body | ConvertTo-Json -Depth 5 -Compress
    Invoke-RestMethod `
        -Uri "$ApiBase/session/$sid/telemetry" `
        -Method Post `
        -ContentType "application/json" `
        -Body $json | Out-Null
}

function Send-Event($sid, $level, $msg) {
    $json = @{ level = $level; msg = $msg } | ConvertTo-Json -Compress
    Invoke-RestMethod `
        -Uri "$ApiBase/session/$sid/event" `
        -Method Post `
        -ContentType "application/json" `
        -Body $json | Out-Null
}

function Start-WaypointProcessing($tourId, $uploadId) {
    Write-Host "  Starting panorama stitching for $uploadId..." -ForegroundColor Yellow
    Invoke-RestMethod `
        -Uri "$ApiBase/api/process/$tourId/$uploadId" `
        -Method Post | Out-Null
}

# --- Main loop ---------------------------------------------------------------
$battery = 95.0
$cursor  = 0

for ($i = 0; $i -lt $Waypoints.Count; $i++) {
    $wp         = $Waypoints[$i]
    $imageCount = $baseCount + $(if ($i -lt $remainder) { 1 } else { 0 })
    $slice      = $allImages[$cursor..($cursor + $imageCount - 1)]
    $cursor    += $imageCount

    Write-Host ""
    Write-Host "=== [$($i+1)/$($Waypoints.Count)] $($wp.name) ($($wp.id)) - $imageCount images ===" -ForegroundColor Cyan

    Send-Telemetry $SessionId @{
        current_index = $i
        camera        = "capturing"
        battery       = [math]::Round($battery, 1)
        waypoint_status = @{
            id              = $wp.id
            status          = "capturing"
            images_total    = $imageCount
            images_captured = 0
            images_uploaded = 0
        }
    }
    Send-Event $SessionId "info" "Arrived at $($wp.id) ($($wp.name))"

    $captured = 0
    foreach ($img in $slice) {
        $captured++

        $uploadId = $wp.id
        if ($wp.artifactIds -and $wp.artifactIds.Count -gt 0) {
            $uploadId = "$($wp.id).artifact.$($wp.artifactIds -join ',')"
        }

        curl.exe -s `
            -F "tour_id=$TourId" `
            -F "waypoint_id=$uploadId" `
            -F "image_index=$captured" `
            -F "image=@$($img.FullName)" `
            "$ApiBase/api/upload-image" | Out-Null

        Send-Telemetry $SessionId @{
            battery         = [math]::Round($battery, 1)
            camera          = "capturing"
            current_index   = $i
            waypoint_status = @{
                id              = $wp.id
                status          = "capturing"
                images_total    = $imageCount
                images_captured = $captured
                images_uploaded = $captured
            }
        }

        Send-Event $SessionId "info" "Captured $($img.Name) ($captured/$imageCount)"
        Write-Host "  [$captured/$imageCount] $($img.Name)"
        $battery -= 0.3
        Start-Sleep -Seconds $DelaySeconds
    }

    # Mark waypoint processing
    Send-Telemetry $SessionId @{
        camera          = "processing"
        current_index   = $i
        waypoint_status = @{
            id              = $wp.id
            status          = "processing"
            images_total    = $imageCount
            images_captured = $imageCount
            images_uploaded = $imageCount
        }
    }
    Send-Event $SessionId "info" "Starting panorama stitching for $($wp.id)"

    $uploadId = $wp.id
    if ($wp.artifactIds -and $wp.artifactIds.Count -gt 0) {
        $uploadId = "$($wp.id).artifact.$($wp.artifactIds -join ',')"
    }
    Start-WaypointProcessing $TourId $uploadId

    # Mark waypoint done after sending it to processing
    Send-Telemetry $SessionId @{
        camera          = "ready"
        current_index   = if ($i + 1 -lt $Waypoints.Count) { $i + 1 } else { $i }
        waypoint_status = @{
            id              = $wp.id
            status          = "done"
            images_total    = $imageCount
            images_captured = $imageCount
            images_uploaded = $imageCount
        }
    }
    Send-Event $SessionId "success" "Completed $($wp.id)"
}

# --- Signal completion -------------------------------------------------------
Send-Telemetry $SessionId @{
    camera = "ready"
    current_index = $Waypoints.Count - 1
    waypoint_status = @{
        id              = $Waypoints[-1].id
        status          = "done"
        images_total    = $baseCount + $(if ($Waypoints.Count - 1 -lt $remainder) { 1 } else { 0 })
        images_captured = $baseCount + $(if ($Waypoints.Count - 1 -lt $remainder) { 1 } else { 0 })
        images_uploaded = $baseCount + $(if ($Waypoints.Count - 1 -lt $remainder) { 1 } else { 0 })
    }
}
Send-Event $SessionId "success" "Route complete - all waypoints done"

Write-Host ""
Write-Host "Route complete. All waypoints processed." -ForegroundColor Green
