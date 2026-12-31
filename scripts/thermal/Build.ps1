param([switch]$Test)
$ErrorActionPreference="Stop"
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$refs=@('/nologo','/codepage:65001','/r:System.Security.dll','/r:System.Management.dll','/r:System.Web.Extensions.dll','/r:System.Drawing.dll','/r:System.Windows.Forms.dll')
$source=Join-Path $PSScriptRoot 'Station.cs'
if($Test) {
  & $compiler @refs /target:exe /main:Test /out:StationTest.exe $source (Join-Path $PSScriptRoot 'Test.cs')
  if ($LASTEXITCODE) {throw 'Could not compile tests'}
  & .\StationTest.exe
  if ($LASTEXITCODE) {throw 'Station verification failed'}
} else {
  & $compiler @refs /target:winexe '/out:ServeHotels Station.exe' $source
  if ($LASTEXITCODE) {throw 'Could not build station'}
  Compress-Archive -LiteralPath '.\ServeHotels Station.exe',(Join-Path $PSScriptRoot 'Readme.txt') -DestinationPath (Join-Path $PSScriptRoot '..\..\vendor\ServeHotels-Print-Station.zip') -Force
}
