# Terraço - instala e conecta o agente neste computador (Windows).
# Faz tudo sozinho: confere Python e Git, baixa o Terraço, instala, conecta ao painel,
# abre uma janela para você escolher a pasta das fotos e deixa o agente processando.
param(
  [string]$Painel = "https://terraco-demo.onrender.com",
  [switch]$Simulado   # usa um Agisoft de mentira (para testar sem a licença)
)
$ErrorActionPreference = "Stop"
function Passo($t) { Write-Host "`n== $t" -ForegroundColor Green }
function Tem($c) { [bool](Get-Command $c -ErrorAction SilentlyContinue) }
function AtualizaPath { $env:Path = [Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [Environment]::GetEnvironmentVariable("Path","User") }

$Destino = Join-Path $env:USERPROFILE "Terraco"

Passo "1/6  Conferindo Git e Python"
if (-not (Tem git)) { winget install --id Git.Git -e --accept-package-agreements --accept-source-agreements; AtualizaPath }
if (-not (Tem py) -and -not (Tem python)) { winget install --id Python.Python.3.12 -e --accept-package-agreements --accept-source-agreements; AtualizaPath }
$py = if (Tem py) { "py" } else { "python" }
$pyArgs = if ($py -eq "py") { @("-3") } else { @() }
if (-not (Tem git) -or (-not (Tem py) -and -not (Tem python))) { throw "Instalei Git/Python, mas preciso que você feche esta janela e rode o instalador de novo." }

Passo "2/6  Baixando o Terraço (o GitHub pode pedir login no navegador)"
if (Test-Path "$Destino\.git") { git -C $Destino fetch origin; git -C $Destino checkout instalador; git -C $Destino pull }
else { git clone -b instalador https://github.com/mv831215-svg/terraco $Destino }

Passo "3/6  Instalando"
if (-not (Test-Path "$Destino\.venv")) { & $py @pyArgs -m venv "$Destino\.venv" }
$vpy = "$Destino\.venv\Scripts\python.exe"
& $vpy -m pip install --quiet --upgrade pip
& $vpy -m pip install --quiet -e "$Destino\packages\pipeline" -e "$Destino\apps\agent"

Passo "4/6  Conectando ao painel"
Write-Host "No painel: Máquinas > Conectar máquina. Copie o código de 6 dígitos."
$codigo = (Read-Host "Digite o código").Trim()
$extra = @(); if ($Simulado) { $extra += "--dry-run" }
& $vpy -m terraco_agent pair $codigo --panel $Painel --name $env:COMPUTERNAME @extra
if ($LASTEXITCODE -ne 0) { throw "Não consegui conectar. Gere um código novo no painel e tente de novo." }

Passo "5/6  Escolhendo a pasta das fotos"
& $vpy -m terraco_agent once | Out-Null     # busca no painel os projetos que esperam fotos
$st = (& $vpy -m terraco_agent status 2>$null) | ConvertFrom-Json
if (-not $st.aguardando_pasta -or $st.aguardando_pasta.Count -eq 0) {
  Write-Host "Nenhum projeto esperando fotos. Crie um projeto no painel (Novo projeto) e rode este instalador de novo." -ForegroundColor Yellow
} else {
  Add-Type -AssemblyName System.Windows.Forms
  foreach ($p in $st.aguardando_pasta) {
    $d = New-Object System.Windows.Forms.FolderBrowserDialog
    $d.Description = "Escolha a pasta com as fotos do projeto: " + $p.name
    $d.ShowNewFolderButton = $false
    if ($d.ShowDialog() -eq "OK") { & $vpy -m terraco_agent folder $p.project_id $d.SelectedPath }
    else { Write-Host ("Pulei o projeto " + $p.name) -ForegroundColor Yellow }
  }
}

Passo "6/6  Processando (deixe esta janela aberta; Ctrl+C para parar)"
& $vpy -m terraco_agent run
