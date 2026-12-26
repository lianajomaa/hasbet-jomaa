' Jomaa launcher (desktop icon and auto-start).
'  - Jomaa already running  -> opens the Jomaa window.
'  - Not running            -> starts it in the background, waits until it is ready, then opens the window.
'  - Could not start        -> shows a message and opens the details window (never fails silently).
' Argument "nobrowser" (used by auto-start): only start the server, no window.
Option Explicit
Dim sh, fso, dir, q, mode, url, checkUrl, i
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
q = Chr(34)
url = "http://localhost:5050"
checkUrl = "http://127.0.0.1:5050/api/auth/status"
mode = ""
If WScript.Arguments.Count > 0 Then mode = LCase(WScript.Arguments(0))

If Not IsRunning() Then
  sh.CurrentDirectory = dir
  ' the server never opens the browser itself here; this script does it once the server answers
  sh.Run "cmd /c " & q & q & dir & "\start.bat" & q & " hidden nobrowser" & q, 0, False
  If mode = "nobrowser" Then WScript.Quit 0
  For i = 1 To 90
    WScript.Sleep 1000
    If IsRunning() Then Exit For
  Next
  If Not IsRunning() Then
    MsgBox "Jomaa could not start." & vbCrLf & vbCrLf & "A window with the details will open now." & vbCrLf & "Please send a screenshot of it.", vbExclamation, "Jomaa"
    sh.Run "cmd /c " & q & q & dir & "\start.bat" & q & q, 1, False
    WScript.Quit 1
  End If
End If

If mode <> "nobrowser" Then OpenWindow
WScript.Quit 0

Function IsRunning()
  Dim http
  IsRunning = False
  On Error Resume Next
  Set http = CreateObject("WinHttp.WinHttpRequest.5.1")
  http.SetTimeouts 2000, 2000, 3000, 3000
  http.Open "GET", checkUrl, False
  http.Send
  If Err.Number = 0 Then
    If http.Status = 200 Then IsRunning = True
  End If
  Err.Clear
  On Error GoTo 0
End Function

Sub OpenWindow()
  Dim paths, p
  paths = Array( _
    sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Google\Chrome\Application\chrome.exe", _
    sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Google\Chrome\Application\chrome.exe", _
    sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Google\Chrome\Application\chrome.exe", _
    sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Microsoft\Edge\Application\msedge.exe", _
    sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Microsoft\Edge\Application\msedge.exe")
  For Each p In paths
    If fso.FileExists(p) Then
      sh.Run q & p & q & " --app=" & url & " --window-size=1366,800", 1, False
      Exit Sub
    End If
  Next
  sh.Run url, 1, False
End Sub
