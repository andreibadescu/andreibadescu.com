Output public/media/terminals/terraform-replace.mp4
Output public/media/terminals/terraform-replace.webm
Output media/terminals/out/terraform-replace.txt
Source media/terminals/_settings.tape
Set FontSize 21
Set Height 840
Hide
Type "cd media/terminals/tf && rm -rf .terraform* terraform.tfstate* && terraform init -input=false >/dev/null && terraform apply -auto-approve -input=false -var zone=1 >/dev/null && clear" Enter
Sleep 12s
Show
Type "terraform plan -var zone=2 -no-color | sed -n '/Terraform will perform/,/^Plan:/p'" Sleep 400ms Enter
Sleep 7s
Hide
Type "cd - >/dev/null" Enter
